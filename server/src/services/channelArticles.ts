import type { ArticlePreview, ChannelArticle, ReaderDocument } from '@timba/shared';
import { decryptText } from '../crypt.js';
import { db, now } from '../db.js';
import { notFound } from '../errors.js';
import type { MessageRow } from '../serialize.js';

function snapshot<T>(value: string | null): T | undefined {
  if (!value) return;
  try {
    return JSON.parse(decryptText(value)) as T;
  } catch {
    return undefined;
  }
}
const visible = `m.thread_id IS NULL AND (m.expires_at IS NULL OR m.expires_at>?)
 AND NOT EXISTS(SELECT 1 FROM message_hidden h WHERE h.message_id=m.id AND h.user_id=?)`;
type Part = {
  id: number;
  item: number;
  text: string;
  cover: string | null;
  teaser: string | null;
  part_count: number | null;
  url: string;
};
export function articlePreviews(ids: number[], viewer?: number) {
  const result = new Map<number, ArticlePreview>();
  if (!ids.length || !viewer) return result;
  const rows = db
    .prepare(
      `SELECT m.id,CASE WHEN i.teaser IS NULL OR i.part_count<>count(*) OVER (PARTITION BY p.item)
 THEN m.text ELSE '' END AS text,p.item,i.url,i.teaser,i.part_count,
 (SELECT mf.file_id FROM message_files mf JOIN files f ON f.id=mf.file_id WHERE mf.message_id=m.id AND f.kind='photo' AND coalesce(f.width,100)>=90 ORDER BY mf.position LIMIT 1) cover
 FROM autopost_messages p JOIN messages m ON m.id=p.message JOIN autopost_items i ON i.id=p.item AND i.chat=m.chat_id
 WHERE p.item IN (SELECT item FROM autopost_messages WHERE message IN (SELECT value FROM json_each(?))) AND ${visible}
 ORDER BY m.id`,
    )
    .all(JSON.stringify(ids), now(), viewer) as Part[];
  const groups = new Map<number, Part[]>();
  for (const part of rows) {
    const list = groups.get(part.item) ?? [];
    list.push(part);
    groups.set(part.item, list);
  }
  for (const parts of groups.values()) {
    const first = parts[0];
    const lines = parts
      .map((p) => p.text.replace(/\n\n\d+\/\d+\s*$/, ''))
      .join('\n')
      .split(/\n+/)
      .map((x) => x.trim())
      .filter(Boolean);
    const title = lines.shift() || '';
    // v40 sometimes captured the Habr author, tag list and read counters before the first paragraph.
    const marker = lines.findIndex((line) => /^Краткое содержание статьи$/i.test(line));
    if (marker >= 0 && marker < 5) {
      const start = lines.findIndex(
        (line, i) => i > marker && (/^(Пост|Статья|Новость)$/i.test(line) || line.length > 135),
      );
      if (start > 0) lines.splice(0, start);
    }
    const body = lines
      .filter(
        (x) =>
          !x.endsWith(first.url) &&
          !/^(?:Краткое содержание статьи|Время чтения|Охват и читатели|Просмотры|Читать далее|Пост$)/i.test(x),
      )
      .join(' ');
    const teaser =
      first.teaser && first.part_count === parts.length
        ? snapshot<Pick<ArticlePreview, 'title' | 'description' | 'length' | 'words'>>(first.teaser)
        : null;
    const preview: ArticlePreview = {
      item: first.item,
      title: title.slice(0, 250),
      description: body.slice(0, 600),
      cover: parts.find((p) => p.cover)?.cover ?? undefined,
      words: body.split(/\s+/).length,
      length: title.length + body.length,
      ...teaser,
      source: URL.canParse(first.url) ? new URL(first.url).hostname : undefined,
      parts: parts.length,
    };
    for (const part of parts) result.set(part.id, preview);
  }
  return result;
}

// The caller checks access to the requested message. Recheck every sibling before
// returning a stored document: a hidden/expired part must never reappear in it.
export function articleRows(
  id: number,
  chat: number,
  viewer: number,
): { rows: MessageRow[]; document?: ReaderDocument; url: ChannelArticle['url'] } {
  const item = db
    .prepare(
      'SELECT i.id,i.reader,i.part_count,i.url FROM autopost_items i JOIN autopost_messages p ON p.item=i.id WHERE p.message=? AND i.chat=?',
    )
    .get(id, chat) as { id: number; reader: string | null; part_count: number | null; url: string } | undefined;
  if (!item) throw notFound();
  const rows = db
    .prepare(
      `SELECT m.* FROM messages m JOIN autopost_messages p ON p.message=m.id WHERE p.item=? AND m.chat_id=? AND ${visible} ORDER BY m.id`,
    )
    .all(item.id, chat, now(), viewer) as MessageRow[];
  if (!rows.some((r) => r.id === id)) throw notFound();
  const document =
    item.reader && rows.length === item.part_count && !rows.some((r) => r.edited_at)
      ? snapshot<ReaderDocument>(item.reader)
      : undefined;
  return { rows, document, url: item.url };
}
