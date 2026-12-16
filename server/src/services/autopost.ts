import fs from 'node:fs/promises';
import sharp from 'sharp';
import type { AutopostConfig, ReaderNode } from '@timba/shared';
import { encryptText } from '../crypt.js';
import { db, now } from '../db.js';
import { hasAdminPerm } from '../adminRoles.js';
import { getChat, membership, type ChatRow } from '../permissions.js';
import { getUserRow, type UserRow, type FileRow } from '../serialize.js';
import { conflict, forbidden, notFound } from '../errors.js';
import { fetchPage } from '../linkPreview.js';
import { txt } from '../strings.js';
import { article, discover, splitArticle } from './articles.js';
import { newUploadPath } from './files.js';
import { insertMessage, publishMessage } from './messages.js';

type Source = {
  id: number;
  actor: number;
  chat: number;
  config: string;
  ready: number;
  failures: number;
  enabled: number;
  silent: number;
  start_hour: number;
  end_hour: number;
};
const query =
  'SELECT s.*,c.enabled,c.silent,c.start_hour,c.end_hour FROM autopost_sources s JOIN autopost_channels c ON c.chat=s.chat';
export function source(id: number) {
  const s = db.prepare(query + ' WHERE s.id=?').get(id) as Source | undefined;
  if (!s) throw notFound();
  return s;
}
export function eligible(chat: ChatRow, user: UserRow) {
  if (chat.type !== 'channel' || user.is_banned || !hasAdminPerm(user, 'chats')) return false;
  const m = membership(chat, user);
  return m.isMember && !m.isBanned && m.canSend && m.rights.changeInfo;
}
export function requireChannel(id: number, user: UserRow) {
  const chat = getChat(id);
  if (!chat || !eligible(chat, user)) throw forbidden();
  return chat;
}
const a = txt.auto;
const describe = (e: unknown) => (e instanceof Error ? e.message.slice(0, 200) : a.failed);
function open(s: Source) {
  const hour = new Date().getUTCHours();
  return hour >= s.start_hour && hour < s.end_hour;
}
function check(initial: Source, manual: boolean) {
  const s = source(initial.id);
  const user = getUserRow(s.actor);
  if (!user) throw forbidden();
  const chat = requireChannel(s.chat, user);
  if (
    !s.enabled ||
    !JSON.parse(s.config).enabled ||
    s.config !== initial.config ||
    s.actor !== initial.actor ||
    (!manual && !open(s))
  )
    throw conflict(a.paused);
  return { chat, user, s };
}

async function picture(url: string, width: number, articleOrigin: string) {
  const { body } = await fetchPage(new URL(url), 'image/*', 8_000_000, true, { timeoutMs: 10000, articleOrigin });
  if (!['jpeg', 'webp', 'gif', 'png', 'heif'].includes((await sharp(body).metadata()).format || ''))
    throw Error(a.image);
  return sharp(body, { limitInputPixels: 32000000 })
    .rotate()
    .resize(width, width, { fit: 'inside', withoutEnlargement: true })
    .webp()
    .toBuffer({ resolveWithObject: true });
}

type Article = Awaited<ReturnType<typeof article>>;
type Photo = Awaited<ReturnType<typeof picture>>;

// Image indexes in the reader must match the order of the surviving attachments.
export async function loadPictures(
  data: Article,
  publish?: {
    check: () => void;
    save: (url: string, photo: Photo) => Promise<void>;
  },
) {
  const kept = new Map<string, string>();
  const errors = new Set<string>();
  let skipped = 0,
    previews = 0;
  for (const url of data.images) {
    if (!publish && previews++ >= 8) {
      kept.set(url, '');
      continue;
    }
    publish?.check();
    let photo: Photo;
    try {
      photo = await picture(url, publish ? 2560 : 360, data.origin);
    } catch (error) {
      skipped++;
      const status = error instanceof Error && /^status (\d{3})$/.exec(error.message);
      errors.add(status ? 'HTTP ' + status[1] : a.image);
      continue;
    }
    if (publish) {
      // Disk and permission errors must still abort the transaction.
      await publish.save(url, photo);
      kept.set(url, url);
    } else {
      kept.set(url, 'data:image/webp;base64,' + photo.data.toString('base64'));
    }
  }
  const blocks = data.blocks
    .map((b) => ({ ...b, images: b.images.filter((url) => kept.has(url)) }))
    .filter((b) => b.text || b.images.length);
  const parts = splitArticle(blocks);
  const urls = parts.flatMap((p) => p.images);
  function remap(nodes: ReaderNode[]): ReaderNode[] {
    const result: ReaderNode[] = [];
    for (const node of nodes) {
      if (typeof node === 'string') result.push(node);
      else if (node.tag === 'img') {
        const image = urls.indexOf(data.images[node.image ?? -1]);
        if (image >= 0) result.push({ ...node, image });
      } else result.push({ ...node, children: remap(node.children ?? []) });
    }
    return result;
  }
  if (!publish) for (const part of parts) part.images = part.images.map((url) => kept.get(url)!);
  const document = skipped ? { ...data.document, nodes: remap(data.document.nodes) } : data.document;
  const warning = skipped ? a.skipped + ' · ' + skipped + ' (' + [...errors].join(', ') + ')' : '';
  return { parts, document, warning };
}

// Stage only files on disk. Message, file metadata and deduplication commit together.
async function send(s: Source, item: number, articleData: Article, manual: boolean) {
  const { teaser } = articleData;
  const staged = new Map<
    string,
    ReturnType<typeof newUploadPath> & { width: number; height: number; size: number }
  >();
  let committed = false;
  try {
    const { parts, document, warning } = await loadPictures(articleData, {
      check: () => check(s, manual),
      save: async (url, { data, info }) => {
        const file = {
          ...newUploadPath('article.webp'),
          width: info.width,
          height: info.height,
          size: data.length,
        };
        staged.set(url, file);
        await fs.writeFile(file.abs, data);
      },
    });
    const { chat, user, s: current } = check(s, manual);
    const rows = db.transaction(() => {
      db.prepare("UPDATE autopost_items SET status='sent',reader=?,teaser=?,part_count=? WHERE id=?").run(
        encryptText(JSON.stringify(document)),
        encryptText(JSON.stringify(teaser)),
        parts.length,
        item,
      );
      return parts.map((p, i) => {
        const files = p.images.map((url) => {
          const f = staged.get(url)!;
          db.prepare(
            "INSERT INTO files(id,uploader_id,kind,path,mime,size,name,width,height,created_at) VALUES(?,?,'photo',?,'image/webp',?,'article.webp',?,?,?)",
          ).run(f.id, user.id, f.rel, f.size, f.width, f.height, now());
          return db.prepare('SELECT * FROM files WHERE id=?').get(f.id) as FileRow;
        });
        const row = insertMessage(chat, user, { text: p.text, files, autopost: true, silent: !!current.silent || i > 0 });
        db.prepare('INSERT INTO autopost_messages(item,message) VALUES(?,?)').run(item, row.id);
        return row;
      });
    })();
    committed = true;
    rows.forEach((row, index) => publishMessage(chat, user, row, undefined, index));
    return warning;
  } finally {
    if (!committed) await Promise.all([...staged.values()].map((f) => fs.rm(f.abs, { force: true })));
  }
}

const active = new Map<number, Promise<string>>();
export function run(s: Source, manual = true, history = 0) {
  if (active.has(s.chat) || active.size >= 3) throw conflict(a.busy);
  const job = processSource(s, manual, history).finally(() => active.delete(s.chat));
  active.set(s.chat, job);
  return job;
}
async function processSource(s: Source, manual: boolean, history: number) {
  const c: AutopostConfig = JSON.parse(s.config);
  if (manual) check(s, manual);
  const warnings: string[] = [];
  let result = '',
    failure = '',
    sent = 0;
  try {
    if (!manual) check(s, manual);
    const list = await discover(c);
    check(s, manual);
    db.transaction(() => {
      const add = db.prepare(
        'INSERT OR IGNORE INTO autopost_items(source,chat,url,stamp,status) VALUES(?,?,?,?,?)',
      );
      for (const [i, x] of list.entries()) {
        add.run(s.id, s.chat, x.url, x.stamp, s.ready || i < history ? 'pending' : 'old');
        if (i < history)
          db.prepare(
            "UPDATE autopost_items SET status='pending',retry=0 WHERE source=? AND url=? AND status='old'",
          ).run(s.id, x.url);
      }
      db.prepare('UPDATE autopost_sources SET ready=1 WHERE id=?').run(s.id);
    })();
    if (!s.ready && !history) result = a.baseline;
    const selected = history ? JSON.stringify(list.slice(0, history).map((entry) => entry.url)) : null;
    const pending = db
      .prepare(
        `SELECT id,url FROM autopost_items i WHERE source=? AND status='pending' AND retry<=?
 AND (? IS NULL OR url IN (SELECT value FROM json_each(?)))
 AND NOT EXISTS(SELECT 1 FROM autopost_items p WHERE p.chat=i.chat AND p.url=i.url AND p.status='sent')
 ORDER BY stamp,id LIMIT ?`,
      )
      .all(s.id, manual ? Number.MAX_SAFE_INTEGER : now(), selected, selected, history || c.limit) as {
      id: number;
      url: string;
    }[];
    for (const item of pending) {
      check(s, manual);
      try {
        const data = await article(c, item.url);
        if (!data.allowed) {
          db.prepare("UPDATE autopost_items SET status='filtered' WHERE id=?").run(item.id);
          continue;
        }
        const warning = await send(s, item.id, data, manual);
        if (warning) warnings.push(warning);
        sent++;
      } catch (e) {
        failure = describe(e) + ' · ' + item.url.slice(0, 180);
        db.prepare("UPDATE autopost_items SET retry=? WHERE id=? AND status='pending'").run(
          now() + 300000,
          item.id,
        );
      }
    }
  } catch (e) {
    failure = describe(e);
  }
  result = [result || a.sent + ' · ' + sent, ...warnings, failure].filter(Boolean).join(' · ');
  const failures = failure ? s.failures + 1 : 0;
  const delay = failures ? Math.min(60, 2 ** Math.min(6, failures)) : c.minutes;
  if (
    db
      .prepare('UPDATE autopost_sources SET due=?,failures=? WHERE id=? AND config=?')
      .run(now() + delay * 60000, failures, s.id, s.config).changes
  ) {
    db.prepare('INSERT INTO autopost_logs(source,stamp,result) VALUES(?,?,?)').run(s.id, now(), result);
    db.prepare(
      'DELETE FROM autopost_logs WHERE source=? AND id NOT IN (SELECT id FROM autopost_logs WHERE source=? ORDER BY id DESC LIMIT 50)',
    ).run(s.id, s.id);
  }
  return result;
}
export function scheduler() {
  const timer = setInterval(() => {
    const due = db
      .prepare(query + " WHERE c.enabled=1 AND json_extract(s.config,'$.enabled')=1 AND due<=? ORDER BY due")
      .all(now()) as Source[];
    for (const s of due) {
      if (active.size >= 3) break;
      if (open(s) && !active.has(s.chat))
        void run(s, false).catch(() =>
          db.prepare('UPDATE autopost_sources SET due=? WHERE id=?').run(now() + 3600000, s.id),
        );
    }
  }, 15000);
  timer.unref();
  return async () => {
    clearInterval(timer);
    await Promise.allSettled(active.values());
  };
}
