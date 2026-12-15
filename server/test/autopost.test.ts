import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { autopostSchema, MAX_MESSAGE_LENGTH } from '@timba/shared';
import { buildApp } from '../src/app.js';
import { config } from '../src/config.js';
import { db, initDb, migrateDatabaseSchema } from '../src/db.js';
import * as net from '../src/linkPreview.js';
import { discover, splitArticle } from '../src/services/articles.js';
import { getMessageRow } from '../src/serialize.js';
import { scheduler } from '../src/services/autopost.js';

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

it('keeps failed images out of the channel and retries the whole article', async () => {
  const chat = (await request('/api/chats/channel', { title: 'Photos', memberIds: [] })).json().id;
  const id = (await request(base + '/sources', { chat, config: payload })).json().id;
  const check = () => request(base + '/run', { id });
  await check();
  links.unshift('photos');
  const before = db.prepare('SELECT id FROM messages WHERE chat_id=?').all(chat);
  const fetch = vi.mocked(net.fetchPage);
  const original = fetch.getMockImplementation()!;
  fetch.mockImplementation(async (...args) => {
    if (args[0].pathname === '/photo') throw Error('unavailable image');
    return original(...args);
  });
  try {
    expect((await check()).body).toContain('unavailable image');
    expect(db.prepare('SELECT id FROM messages WHERE chat_id=?').all(chat)).toEqual(before);
  } finally {
    fetch.mockImplementation(original);
  }
  expect((await check()).body).toContain('Опубликовано · 1');
});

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
