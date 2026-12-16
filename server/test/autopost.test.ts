import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { autopostSchema, MAX_MESSAGE_LENGTH, notebookTables } from '@timba/shared';
import { buildApp } from '../src/app.js';
import { config } from '../src/config.js';
import { db, initDb, migrateDatabaseSchema } from '../src/db.js';
import * as net from '../src/linkPreview.js';
import { article, discover, splitArticle } from '../src/services/articles.js';
import { getMessageRow } from '../src/serialize.js';
import { scheduler } from '../src/services/autopost.js';
import { addMember, unreadMessages } from '../src/services/chats.js';
import { deleteSubscription, saveSubscription, setPushSenderForTest } from '../src/push.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'auto-'));
let app: Awaited<ReturnType<typeof buildApp>>, cookie: string;
const base = '/api/admin/autopost';
const url = 'https://example.org/';
let links = ['old'];
const payload = { url, include: 'имер' };
const request = async (route: string, body?: object) =>
  app.inject({ method: body ? 'POST' : 'GET', url: route, headers: { cookie }, payload: body });
beforeAll(async () => {
  config.dataDir = tmp;
  config.adminPassword = 'adminpass';
  const database = initDb(':memory:', 39);
  migrateDatabaseSchema(database);
  expect(database.prepare('SELECT * FROM autopost_sources').all()).toEqual([]);
  database.close();
  app = await buildApp({ dbFile: ':memory:' });
  const auth = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { username: 'admin', password: 'adminpass' },
  });
  cookie = String(auth.headers['set-cookie']).split(';')[0];
  const png = await sharp({ create: { width: 12, height: 10, channels: 3, background: 'red' } })
    .png()
    .toBuffer();
  vi.spyOn(net, 'fetchPage').mockImplementation(async (u) => {
    const html =
      u.pathname === '/'
        ? '<link rel="alternate" type="application/rss+xml" href="/rss">'
        : u.pathname === '/rss'
          ? '<rss version="2.0"><channel>' +
            links.map((x) => '<item><link>' + url + x + '</link></item>').join('') +
            '</channel></rss>'
          : u.pathname === '/atom'
            ? '<feed xmlns="http://www.w3.org/2005/Atom"><entry><link href="/story"/></entry></feed>'
            : u.pathname === '/section'
              ? '<article><h2><a href="/news?utm_medium=b">News</a></h2></article>'
              : '<article><h1>Пример</h1><p>' +
                'текст. '.repeat(900) +
                '</p><img src="/photo"><p>Финал</p></article>';
    return { url: u, body: u.pathname === '/photo' ? png : Buffer.from(html), contentType: 'text/html' };
  });
});
afterAll(async () => {
  vi.restoreAllMocks();
  await app?.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});
it('supports Atom, HTML and safe splitting', async () => {
  for (const [path, end] of [
    ['atom', 'story'],
    ['section', 'news'],
  ]) {
    expect((await discover(autopostSchema.parse({ url: url + path })))[0].url).toBe(url + end);
  }
  const parts = splitArticle([{ text: '😀'.repeat(5000), images: Array(15).fill('a') }]);
  expect(parts.every((p) => p.text.length <= MAX_MESSAGE_LENGTH && p.images.length <= 10)).toBe(true);
});
it('skips baseline, previews, commits ordered local media and prevents duplicates', async () => {
  const response = await request('/api/chats/channel', { title: 'News', memberIds: [] });
  expect(response.statusCode, response.body).toBe(200);
  const chat = response.json().id;
  const list = await request(base + '/');
  expect(list.json()).toMatchObject([{ chat }]);
  const create = await request(base + '/sources', { chat, config: payload });
  expect(create.statusCode, create.body).toBe(200);
  const id = create.json().id;
  const check = () => request(base + '/run', { id });
  expect((await check()).body).toContain('исходный');
  links.unshift('new');
  const preview = await request(base + '/preview', payload);
  expect(preview.body).toContain('data:image/webp');
  expect((await check()).body).toContain('Опубликовано · 1');
  expect((await check()).body).toContain('Опубликовано · 0');
  const items = db.prepare('SELECT message FROM autopost_messages ORDER BY message').all() as {
    message: number;
  }[];
  const rows = items.map((x) => getMessageRow(x.message)!);
  expect(rows.length).toBeGreaterThan(2);
  expect(rows[0].silent).toBe(0);
  expect(rows.slice(1).every((r) => r.silent)).toBe(true);
  expect(rows.at(-1)?.text).toContain(url + 'new');
  expect(rows.at(-1)?.kind).toBe('media');
  expect((await request(base + '/run', { id, history: 5 })).body).toContain('Опубликовано · 1');
  expect((await request(base + '/sources', { chat, config: { url: 'http://127.0.0.1/' } })).statusCode).toBe(400);
});

it('checks permissions, pause, filters, retry, history selection and cross-source deduplication', async () => {
  expect((await app.inject({ method: 'GET', url: base + '/' })).statusCode).toBe(401);
  const chat = (await request('/api/chats/channel', { title: 'Second', memberIds: [] })).json().id;
  const add = async () => (await request(base + '/sources', { chat, config: payload })).json().id;
  const id = await add();
  const check = (history = 0) => request(base + '/run', { id, history });
  const settings = async (enabled: boolean) =>
    app.inject({
      method: 'PUT',
      url: base + '/channels/' + chat,
      headers: { cookie },
      payload: { enabled, silent: true, start_hour: 0, end_hour: 24 },
    });
  await settings(false);
  expect((await check()).statusCode).toBe(409);
  await settings(true);
  await check();
  links.unshift('latest', 'earlier');
  await check(1);
  expect(db.prepare("SELECT url FROM autopost_items WHERE source=? AND status='sent'").get(id)).toEqual({
    url: url + 'latest',
  });
  const second = await add();
  expect((await request(base + '/run', { id: second, history: 1 })).body).toContain('Опубликовано · 0');
  vi.mocked(net.fetchPage).mockRejectedValueOnce(Error('timeout'));
  expect((await check()).body).toContain('timeout');
  expect((await check()).body).toContain('Опубликовано · 1');
  const filtered = await request(base + '/preview', { ...payload, exclude: 'пример' });
  expect(filtered.json().allowed).toBe(false);
  expect((await request(base + '/preview', { ...payload, body: '.missing' })).statusCode).toBe(400);
});

it.each([true, false])(
  'skips HTTP 403 photos in preview and publication, surviving picture: %s',
  async (mixed) => {
    const chat = (await request('/api/chats/channel', { title: 'Photos', memberIds: [] })).json().id;
    const id = (await request(base + '/sources', { chat, config: payload })).json().id;
    const check = () => request(base + '/run', { id });
    await check();
    const slug = mixed ? 'mixed-photos' : 'no-photos';
    links.unshift(slug);
    const fetch = vi.mocked(net.fetchPage);
    const original = fetch.getMockImplementation()!;
    const origins: string[] = [];
    fetch.mockImplementation(async (...args) => {
      if (args[0].pathname === '/blocked') {
        origins.push(args[4].articleOrigin ?? '');
        throw Error('status 403');
      }
      if (args[0].pathname === '/' + slug)
        return {
          url: args[0],
          contentType: 'text/html',
          body: Buffer.from(
            '<article><h1>Пример</h1><p>Начало</p><img src="/blocked"><p>Середина</p>' +
              (mixed ? '<img src="/photo">' : '') +
              '<p>Конец</p></article>',
          ),
        };
      return original(...args);
    });
    try {
      const preview = await request(base + '/preview', payload);
      expect(preview.statusCode).toBe(200);
      expect(preview.json().warning).toContain('HTTP 403');
      expect(preview.body.includes('data:image/webp')).toBe(mixed);
      const result = await check();
      expect(result.body).toContain('Опубликовано · 1');
      expect(result.body).toContain('HTTP 403');
      expect(origins).toEqual(['https://example.org', 'https://example.org']);
      const rows = db
        .prepare(
          'SELECT p.message FROM autopost_messages p JOIN autopost_items i ON i.id=p.item WHERE i.source=? ORDER BY p.message',
        )
        .all(id) as { message: number }[];
      expect(rows.length).toBe(mixed ? 2 : 1);
      const full = (await request('/api/messages/' + rows[0].message + '/article')).json();
      expect(full.messages.at(-1).attachments).toHaveLength(mixed ? 1 : 0);
      expect(full.messages.at(-1).text).toContain('Конец');
      const nodes = full.document.nodes;
      expect(nodes.map((n: { tag: string }) => n.tag)).toEqual(mixed ? ['p', 'p', 'img', 'p'] : ['p', 'p', 'p']);
      if (mixed) expect(nodes[2].image).toBe(0);
      expect(db.prepare('SELECT failures FROM autopost_sources WHERE id=?').get(id)).toEqual({ failures: 0 });
    } finally {
      fetch.mockImplementation(original);
    }
    expect((await check()).body).toContain('Опубликовано · 0');
  },
);

it('resumes scheduled sources after a timer restart without replaying the baseline', async () => {
  const chat = (await request('/api/chats/channel', { title: 'Scheduled', memberIds: [] })).json().id;
  const id = (await request(base + '/sources', { chat, config: payload })).json().id;
  const tick = async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const stop = scheduler();
    try {
      vi.advanceTimersByTime(15000);
    } finally {
      await stop();
      vi.useRealTimers();
    }
  };
  await tick();
  expect(db.prepare('SELECT ready FROM autopost_sources WHERE id=?').get(id)).toEqual({ ready: 1 });
  links.unshift('scheduled-story');
  await tick();
  const published = () => db.prepare("SELECT url FROM autopost_items WHERE source=? AND status='sent'").all(id);
  expect(published()).toEqual([]);
  db.prepare('UPDATE autopost_sources SET due=0 WHERE id=?').run(id);
  await tick();
  expect(published()).toEqual([{ url: url + 'scheduled-story' }]);
});

it('retains semantic blocks and in-place photos, removes Habr metadata and unsafe markup', async () => {
  const chat = (await request('/api/chats/channel', { title: 'Reader', memberIds: [] })).json();
  expect(chat.articleLimit).toBe(300);
  const id = (await request(base + '/sources', { chat: chat.id, config: { url } })).json().id;
  const fetch = vi.mocked(net.fetchPage);
  const original = fetch.getMockImplementation()!;
  fetch.mockImplementation(async (...args) => {
    const u = args[0];
    if (u.pathname === '/')
      return {
        url: u,
        contentType: 'text/html',
        body: Buffer.from('<article><a href="https://habr.com/ru/story">Article</a></article>'),
      };
    if (u.hostname === 'habr.com' && u.pathname === '/ru/story')
      return {
        url: u,
        contentType: 'text/html',
        body: Buffer.from(`
 <meta property="og:description" content="Анонс с сайта">
 <article><h1>Обзор</h1><div>Время чтения 3 мин</div><img src="/avatar.jpg">
 <div id="post-content-body"><p>Первый <strong>абзац</strong></p><img src="/photo" onerror="evil()">
 <h2>Раздел</h2><p>Секрет второго абзаца</p><a href="/ru/">Ссылка</a>
 <a href="javascript:evil()">Не ссылка</a><script>evil()</script><ol><li>Пункт</li></ol><pre><code>print(1)</code></pre>
 <table><tr><td>Значение</td></tr></table><blockquote>Цитата</blockquote></div></article>`),
      };
    return original(...args);
  });
  try {
    const result = await request(base + '/run', { id, history: 1 });
    expect(result.body).toContain('Опубликовано · 1');
  } finally {
    fetch.mockImplementation(original);
  }
  const rows = db
    .prepare(
      'SELECT p.message,i.reader,i.teaser FROM autopost_messages p JOIN autopost_items i ON i.id=p.item WHERE i.source=? ORDER BY p.message',
    )
    .all(id) as { message: number; reader: string; teaser: string }[];
  expect(rows).toHaveLength(2);
  expect(rows[0].reader).toMatch(/^enc1:/);
  expect(rows[0].teaser).toMatch(/^enc1:/);
  const endpoint = '/api/messages/' + rows[0].message + '/article';
  const full = await request(endpoint);
  expect(full.statusCode).toBe(200);
  expect(full.json().messages[0].article).toMatchObject({
    title: 'Обзор',
    description: 'Анонс с сайта',
    parts: 2,
    source: 'habr.com',
  });
  expect(full.body).not.toMatch(/evil|Время чтения|avatar.jpg/);
  expect(
    full
      .json()
      .document.nodes.filter((n: unknown) => typeof n !== 'string')
      .slice(0, 3)
      .map((n: { tag: string }) => n.tag),
  ).toEqual(['p', 'img', 'h2']);
  expect(full.body).toContain('https://habr.com/ru/');
  for (const tag of ['strong', 'blockquote', 'code', 'table', 'ol'])
    expect(full.body).toContain('"tag":"' + tag + '"');
  const owner = (db.prepare("SELECT id FROM users WHERE username='admin'").get() as { id: number }).id;
  db.prepare('INSERT INTO message_hidden(message_id,user_id) VALUES(?,?)').run(rows[1].message, owner);
  const hidden = await request(endpoint);
  expect(hidden.json().document).toBeUndefined();
  expect(hidden.body).not.toMatch(/Секрет второго абзаца|Анонс с сайта/);
  expect((await request('/api/messages/' + rows[1].message + '/article')).statusCode).toBe(404);
  db.prepare('DELETE FROM message_hidden WHERE message_id=?').run(rows[1].message);
  db.prepare('DELETE FROM messages WHERE id=?').run(rows[1].message);
  expect((await request(endpoint)).json().document).toBeUndefined();
});

it('synchronizes channel and admin settings and only extends the channel post limit when enabled', async () => {
  const chat = (await request('/api/chats/channel', { title: 'Manual', memberIds: [], articleLimit: 0 })).json();
  const route = '/api/chats/' + chat.id;
  const send = () => request(route + '/messages', { text: 'a'.repeat(5000) });
  expect((await send()).statusCode).toBe(400);
  const saved = await app.inject({
    method: 'PUT',
    url: base + '/channels/' + chat.id,
    headers: { cookie },
    payload: { articleLimit: 450, enabled: true, silent: false, start_hour: 0, end_hour: 24 },
  });
  expect(saved.statusCode).toBe(200);
  expect((await request(route)).json().articleLimit).toBe(450);
  expect((await send()).statusCode).toBe(200);
  expect(
    (await app.inject({ method: 'PATCH', url: route, headers: { cookie }, payload: { articleLimit: 700 } })).json()
      .articleLimit,
  ).toBe(700);
  expect((await request(base + '/')).json().find((c: { chat: number }) => c.chat === chat.id).articleLimit).toBe(
    700,
  );
});

it.each([
  ['vc.ru', 'content__body', 'content-info'],
  ['www.notebookcheck.net', 'tx-nbc2fe-pi1', 'authorinfo'],
  ['ru.beincrypto.com', 'entry-content', 'post-meta'],
  ['smart-lab.ru', 'topic-content', 'topic-tags'],
])('extracts the article, ignoring site navigation and counters on %s', async (host, body, skip) => {
  const page = new URL('https://' + host + '/story');
  vi.mocked(net.fetchPage).mockResolvedValueOnce({
    url: page,
    contentType: 'text/html',
    body: Buffer.from(`<h1>Заголовок</h1><article>Рекомендации<div class="${body}">
      <div class="${skip}">Охват</div><p>Начало статьи</p>
      <img src="/avatar.png"><img src="/photo.jpg"><p>Продолжение</p></div></article>`),
  });
  const result = await article(autopostSchema.parse({ url: page.href }), page.href);
  expect(result.teaser.description).toBe('Начало статьи Продолжение');
  expect(result.parts.flatMap((p) => p.images)).toEqual([new URL('/photo.jpg', page).href]);
});

it('groups legacy imports without needing a cached document', async () => {
  const chat = (await request('/api/chats/channel', { title: 'Legacy', memberIds: [] })).json().id;
  const id = (await request(base + '/sources', { chat, config: payload })).json().id;
  await request(base + '/run', { id, history: 1 });
  db.prepare('UPDATE autopost_items SET reader=NULL,teaser=NULL,part_count=NULL WHERE source=?').run(id);
  const post = db
    .prepare(
      'SELECT p.message FROM autopost_messages p JOIN autopost_items i ON i.id=p.item WHERE i.source=? ORDER BY p.message DESC LIMIT 1',
    )
    .get(id) as { message: number };
  const legacy = (await request('/api/messages/' + post.message + '/article')).json();
  expect(legacy.document).toBeUndefined();
  expect(legacy.messages.length).toBeGreaterThan(1);
  expect(legacy.messages[0].article.title).toBe('Пример');
  expect(legacy.messages.at(-1).article.item).toBe(legacy.messages[0].article.item);
});

it('retains table structure, captions, merged cells and non-table specification rows', async () => {
  const page = new URL('https://www.notebookcheck.net/review');
  vi.mocked(net.fetchPage).mockResolvedValueOnce({
    url: page,
    contentType: 'text/html',
    body: Buffer.from(`<h1>Tablet</h1><article>
      <div class="toc">Unwanted contents</div>
      <div class="specs_element"><div class="specs_element_caption">Processor</div><div>MediaTek</div></div>
      <div class="specs_element"><div class="specs_element_caption">Memory</div><div>12 GB</div></div>
      <dl><dt>Battery</dt><dd>8000 mAh</dd></dl>
      <div role="table"><div role="row"><div role="rowheader">Size</div><div role="cell">12 inches</div></div></div>
      <table><caption>Comparison</caption><thead><tr><th colspan="2">Test</th></tr></thead>
      <tbody><tr><td rowspan="2">Model</td><td>First</td></tr><tr><td>Second</td></tr></tbody>
      <tfoot><tr><td colspan="99999">Total</td></tr></tfoot></table>
      </article>`),
  });
  const result = await article(autopostSchema.parse({ url: page.href }), page.href);
  const tables = result.document.nodes.filter((n) => typeof n !== 'string' && n.tag === 'table');
  expect(tables).toHaveLength(4);
  const tree = JSON.stringify(tables);
  expect(tree).toContain('"rowSpan":2');
  expect(tree).toContain('"colSpan":2');
  expect(tree).toContain('"tag":"caption"');
  expect(tree).toContain('"tag":"tfoot"');
  expect(tree).not.toContain('99999');
  const text = result.parts.map((p) => p.text).join('\n');
  expect(text).toContain('Processor | MediaTek');
  expect(text).toContain('Memory | 12 GB');
  expect(text).toContain('Battery | 8000 mAh');
  expect(text).toContain('Size | 12 inches');
  expect(text).not.toContain('Unwanted contents');
});

it('restores legacy Notebookcheck specifications without shifting missing values', () => {
  const nodes = notebookTables([
    'Intro',
    'Processor',
    'MediaTek',
    'Graphics adapter',
    'Memory',
    '12 GB',
    'Conclusion',
  ]);
  expect(nodes).toMatchObject([
    'Intro',
    {
      tag: 'table',
      children: [
        {
          tag: 'tbody',
          children: [
            { children: [{ children: ['Processor'] }, { children: ['MediaTek'] }] },
            { children: [{ children: ['Graphics adapter'] }, { children: ['—'] }] },
            { children: [{ children: ['Memory'] }, { children: ['12 GB'] }] },
          ],
        },
      ],
    },
    'Conclusion',
  ]);
  expect(notebookTables(['Display', 'Some unrelated paragraph'])).toEqual(['Display', 'Some unrelated paragraph']);
});

it('matches Notebookcheck scores to models and average rows without consuming the next model', () => {
  const result = notebookTables([
    'Samsung PM9A1 MZVL22T0HBLB',
    '69.8 pt',
    'Minisforum MS-S1 Max',
    'Kingston OM8TAP42048K1-A00',
    '62.4 pt',
    'Average Micron 2500 2TB MTFDKBA2T0QGN-1BN1AABGA',
    '62.3 pt',
    'Minisforum M2 Pro',
    'YMTC PC411-1TB',
    '57.2 pt',
    'Average of class Mini PC',
    '55.6 pt',
    'Acemagic M1A Pro+',
  ]);
  expect(result).toMatchObject([
    {
      tag: 'table',
      children: [
        {
          tag: 'tbody',
          children: [
            {
              children: [{ children: [{ children: ['Samsung PM9A1 MZVL22T0HBLB'] }] }, { children: ['69.8 pt'] }],
            },
            {
              children: [
                {
                  children: [{ children: ['Minisforum MS-S1 Max'] }, { children: ['Kingston OM8TAP42048K1-A00'] }],
                },
                { children: ['62.4 pt'] },
              ],
            },
            {
              children: [
                { children: [{ children: ['Average Micron 2500 2TB MTFDKBA2T0QGN-1BN1AABGA'] }] },
                { children: ['62.3 pt'] },
              ],
            },
            {
              children: [
                { children: [{ children: ['Minisforum M2 Pro'] }, { children: ['YMTC PC411-1TB'] }] },
                { children: ['57.2 pt'] },
              ],
            },
            { children: [{ children: [{ children: ['Average of class Mini PC'] }] }, { children: ['55.6 pt'] }] },
          ],
        },
      ],
    },
    'Acemagic M1A Pro+',
  ]);
});

it('recognizes nested benchmark rows and preserves isolated scores', () => {
  const results = ['69.8 pt', '62.4 pt'].map((value) => ({
    tag: 'div',
    children: [
      { tag: 'a', href: 'https://example.org/', children: ['Model'] },
      'SSD',
      { tag: 'div', children: [value] },
    ],
  }));
  expect(notebookTables(results)).toMatchObject([{ tag: 'table' }]);
  expect(notebookTables(['Title', '69.8 pt', 'Conclusion'])).toEqual(['Title', '69.8 pt', 'Conclusion']);
});

it('counts and notifies once per imported article, including the publishing admin', async () => {
  const chat = (await request('/api/chats/channel', { title: 'Notifications', memberIds: [] })).json();
  const admin = (db.prepare("SELECT id FROM users WHERE username='admin'").get() as { id: number }).id;
  const reader = (await app.inject({
    method: 'POST',
    url: '/api/auth/register',
    remoteAddress: '10.7.0.17',
    payload: { username: 'post_reader', password: 'secret123', firstName: 'Reader', phone: '' },
  })).json().id;
  addMember(chat.id, reader);
  const id = (await request(base + '/sources', { chat: chat.id, config: payload })).json().id;
  const check = () => request(base + '/run', { id });
  await check();
  const pushes: string[] = [];
  const users = [admin, reader];
  const endpoint = (user: number) => url + user;
  for (const user of users) {
    const session = db.prepare('SELECT id FROM sessions WHERE user_id=?').get(user) as { id: string };
    saveSubscription(user, session.id, { endpoint: endpoint(user), keys: { auth: 'a', p256dh: 'b' } });
  }
  setPushSenderForTest(async (target, body) => {
    if (body.chatId === chat.id) pushes.push(target);
  });
  try {
    const before = unreadMessages(admin);
    links.unshift('notify-one');
    await check();
    const current = (await request('/api/chats/' + chat.id)).json();
    expect(current.lastMessage.article.parts).toBeGreaterThan(1);
    expect(current.lastReadId).toBe(chat.lastReadId);
    expect(current.unreadCount).toBe(1);
    expect(unreadMessages(admin)).toBe(before + 1);
    expect(unreadMessages(reader, chat.id)).toBe(1);
    expect(pushes.sort()).toEqual(users.map(endpoint).sort());

    pushes.length = 0;
    db.prepare('UPDATE chat_members SET notify_muted=1 WHERE chat_id=? AND user_id=?').run(chat.id, reader);
    links.unshift('notify-two');
    await check();
    expect(pushes).toEqual([endpoint(admin)]);
    expect(unreadMessages(reader, chat.id)).toBe(2);
    expect(unreadMessages(admin, chat.id)).toBe(2);
    const latest = (await request('/api/chats/' + chat.id)).json().lastMessage;
    await request('/api/chats/' + chat.id + '/read', { messageId: latest.id });
    expect(unreadMessages(admin, chat.id)).toBe(0);
    expect((await request('/api/chats/' + chat.id + '/messages', { text: 'Manual' })).statusCode).toBe(200);
    expect(unreadMessages(admin, chat.id)).toBe(0);
    expect(unreadMessages(reader, chat.id)).toBe(3);
    expect(pushes).toEqual([endpoint(admin)]);
  } finally {
    setPushSenderForTest(null);
    for (const user of users) deleteSubscription(user, endpoint(user));
  }
});
