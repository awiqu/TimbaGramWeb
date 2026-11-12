import { transcribe } from '../src/services/transcribe.js';
import { getUserRow } from '../src/serialize.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app.js';
import { config } from '../src/config.js';
import { db, now } from '../src/db.js';
import { encryptText } from '../src/crypt.js';
import { setMailSenderForTest, type OutgoingMail } from '../src/mailer.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'timba-enhancements-'));
let app: FastifyInstance, seq = 0;
beforeAll(async () => { config.dataDir = tmp; config.smtpPass = ''; config.adminPassword = 'adminpass'; app = await buildApp({ dbFile: ':memory:' }); });
afterAll(async () => { vi.unstubAllGlobals(); setMailSenderForTest(null); await app.close(); fs.rmSync(tmp, { recursive: true, force: true }); });
async function account() {
  const username = `feature_${++seq}`;
  const res = await app.inject({ method: 'POST', url: '/api/auth/register', payload: { username, password: 'secret123', firstName: username }, remoteAddress: `10.32.0.${seq}` });
  expect(res.statusCode).toBe(200);
  let cookie = res.cookies.map(c => `${c.name}=${c.value}`).join('; ');
  const id = res.json().id as number;
  return { id, username, cookie, async req(method: string, url: string, payload?: unknown) {
    const r = await app.inject({ method: method as 'GET', url, headers: { cookie }, payload: payload as object });
    return { status: r.statusCode, body: r.json() };
  } };
}

describe('message tools', () => {
  it('syncs encrypted drafts and returns concurrent versions without overwriting; rejects other chats', async () => {
    const a = await account(), b = await account();
    const chat = (await a.req('POST', '/api/chats/private', { userId: a.id })).body;
    const key = `draft:${chat.id}`;
    const first = await a.req('PUT', '/api/me/drafts', { key, text: 'Секретный черновик', revision: 0 });
    expect(first.body.draft.revision).toBe(1);
    const raw = db.prepare('SELECT text AS ciphertext FROM drafts WHERE user_id=?').get(a.id) as { ciphertext: string };
    expect(raw.ciphertext).toMatch(/^enc1:/);
    const conflict = await a.req('PUT', '/api/me/drafts', { key, text: 'Вторая версия', revision: 0 });
    expect(conflict.body.conflict).toBe(true); expect(conflict.body.draft.text).toBe('Секретный черновик');
    expect((await b.req('GET', '/api/me/drafts')).body).toEqual([]);
    expect((await b.req('PUT', '/api/me/drafts', { key, text: 'Чужая', revision: 1 })).status).toBe(403);
    expect((await a.req('PUT', '/api/me/drafts', { key, text: '', revision: 1 })).body.draft.revision).toBe(2);
    expect((await a.req('GET', '/api/me/drafts')).body[0].text).toBe('');
    db.prepare('DELETE FROM drafts WHERE user_id=?').run(a.id);
    const restored = (await a.req('PUT', '/api/me/drafts', { key, text: 'Копия после восстановления базы', revision: 2 })).body;
    expect(restored.conflict).toBe(true); expect(restored.draft).toMatchObject({ key, revision: 0, text: '' });
  });
  it('gates saved annotations by Premium, preserves read access after expiry and links originals', async () => {
    const a = await account(), b = await account();
    const chat = (await a.req('POST', '/api/chats/private', { userId: b.id })).body;
    const saved = (await a.req('POST', '/api/chats/private', { userId: a.id })).body;
    const source = (await a.req('POST', `/api/chats/${chat.id}/messages`, { text: 'Билеты в отпуск' })).body;
    const m = (await a.req('POST', '/api/messages/forward', { ids: [source.id], fromChatId: chat.id, toChatId: saved.id })).body[0];
    expect((await a.req('PUT', `/api/messages/${m.id}/saved-meta`, { tags: ['Отпуск'], note: 'Взять паспорт' })).status).toBe(403);
    db.prepare('UPDATE users SET premium_until=? WHERE id=?').run(now()+86400_000, a.id);
    expect((await a.req('PUT', `/api/messages/${m.id}/saved-meta`, { tags: ['Отпуск','Отпуск'], note: 'Взять паспорт' })).status).toBe(200);
    expect((await a.req('GET', `/api/messages/${m.id}/saved-meta`)).body).toEqual({ tags: ['Отпуск'], note: 'Взять паспорт', sourceId: source.id });
    expect((await a.req('GET', `/api/chats/${saved.id}/search?tag=${encodeURIComponent('Отпуск')}`)).body.messages.map((x: { id: number }) => x.id)).toContain(m.id);
    expect((await b.req('GET', `/api/messages/${m.id}/saved-meta`)).status).toBe(403);
    db.prepare('UPDATE users SET premium_until=0 WHERE id=?').run(a.id);
    expect((await a.req('GET', `/api/messages/${m.id}/saved-meta`)).body.note).toBe('Взять паспорт');
    expect((await a.req('PUT', `/api/messages/${m.id}/saved-meta`, { tags: [], note: '' })).status).toBe(403);
    await a.req('POST', '/api/messages/delete', { ids: [m.id], forAll: false });
    expect((await a.req('GET', `/api/chats/${saved.id}/saved-tags`)).body).toEqual([]);
    expect((await a.req('GET', `/api/messages/${m.id}/saved-meta`)).status).toBe(404);
  });
  it('continues past a scan window, respects date/author filters and hidden messages', async () => {
    const a = await account(), b = await account();
    const chat = (await a.req('POST', '/api/chats/private', { userId: b.id })).body;
    const insert = db.prepare("INSERT INTO messages(chat_id,sender_id,kind,text,created_at) VALUES (?,?,'text',?,?)");
    const old = Number(insert.run(chat.id, a.id, encryptText('Архивная находка'), 1000).lastInsertRowid);
    db.transaction(() => { for(let i=0;i<5100;i++) insert.run(chat.id, b.id, encryptText('другое'), 2000); })();
    const first = (await a.req('GET', `/api/chats/${chat.id}/search?q=${encodeURIComponent('находка')}`)).body;
    expect(first.messages).toEqual([]); expect(first.incomplete).toBe(true); expect(first.hasMore).toBe(true);
    const next = (await a.req('GET', `/api/chats/${chat.id}/search?q=${encodeURIComponent('находка')}&before=${first.nextBefore}`)).body;
    expect(next.messages[0].id).toBe(old);
    expect((await a.req('GET', `/api/chats/${chat.id}/search?from=${a.id}&since=999&until=1001`)).body.messages[0].id).toBe(old);
    await a.req('POST', '/api/messages/delete', { ids: [old], forAll: false });
    expect((await a.req('GET', `/api/chats/${chat.id}/search?from=${a.id}`)).body.messages).toEqual([]);
  });
  it('finds file names, voice transcripts and channel comments without exposing them to non-members', async () => {
    const a = await account(), b = await account(), stranger = await account();
    const channel = (await a.req('POST', '/api/chats/channel', { title: 'Архив', memberIds: [b.id] })).body;
    const post = (await a.req('POST', `/api/chats/${channel.id}/messages`, { text: 'Обсуждение' })).body;
    const comment = (await b.req('POST', `/api/chats/${channel.id}/messages`, { text: 'Согласованный бюджет', threadId: post.id })).body;
    expect((await b.req('GET', `/api/search/messages?q=${encodeURIComponent('бюджет')}`)).body.messages[0].threadId).toBe(post.id);
    db.prepare("INSERT INTO files(id,uploader_id,kind,path,mime,size,name,created_at,transcript) VALUES ('search-voice',?,'voice','fixture.ogg','audio/ogg',12,?, ?, ?)").run(a.id, 'совещание.ogg', now(), 'Доставка во вторник');
    db.prepare('INSERT INTO message_files(message_id,file_id,position) VALUES (?,?,0)').run(comment.id, 'search-voice');
    expect((await b.req('GET', `/api/search/messages?q=${encodeURIComponent('совещание')}&kind=voice`)).body.messages[0].id).toBe(comment.id);
    expect((await b.req('GET', `/api/search/messages?q=${encodeURIComponent('доставка')}`)).body.messages[0].id).toBe(comment.id);
    expect((await stranger.req('GET', `/api/search/messages?q=${encodeURIComponent('доставка')}`)).body.messages).toEqual([]);
    expect((await stranger.req('GET', `/api/chats/${channel.id}/search?q=${encodeURIComponent('доставка')}`)).status).toBe(403);
  });
  it('applies contacts and personal exceptions on the server, with deny/block priority', async () => {
    const a = await account(), b = await account(), c = await account();
    db.prepare('UPDATE users SET phone=? WHERE id=?').run('79998887766', a.id);
    await a.req('PUT', '/api/me/privacy', { phone: 'contacts', lastSeen: 'contacts' });
    expect((await b.req('GET', `/api/users/${a.id}`)).body.phone).toBeNull();
    await a.req('POST', '/api/contacts', { userId: b.id });
    expect((await b.req('GET', `/api/users/${a.id}`)).body.phone).toBe('79998887766');
    await a.req('PUT', '/api/me/privacy', { exceptions: { phone: { allow: [c.id,b.id], deny: [b.id] } } });
    expect((await b.req('GET', `/api/users/${a.id}`)).body.phone).toBeNull();
    expect((await c.req('GET', `/api/users/${a.id}`)).body.phone).toBe('79998887766');
    expect((await a.req('GET', `/api/me/profile-preview?viewer=${c.id}`)).body.phone).toBe('79998887766');
  });
});

describe('email second factor', () => {
  it('does not create a session before verification; trusts only a secret cookie, supports revoke and expiry', async () => {
    const a = await account(); const mails: OutgoingMail[] = [];
    db.prepare('UPDATE users SET email=?,email_verified_at=?,email_2fa=1 WHERE id=?').run('factor@example.com', now(), a.id);
    setMailSenderForTest(async m => { mails.push(m); });
    const login = () => app.inject({ method: 'POST', url: '/api/auth/login', headers: { cookie: 'tg_device=secondfactor_browser_123' }, payload: { username: a.username, password: 'secret123' } });
    const challenge = await login(); expect(challenge.json().twoFactorRequired).toBe(true);
    expect(challenge.cookies.some(c => c.name === 'tg_session')).toBe(false);
    const code = /\b(\d{6})\b/.exec(mails[0]!.subject)![1];
    const verify = (otp: string, token = challenge.json().challenge) => app.inject({ method: 'POST', url: '/api/auth/login/verify', headers: { cookie: 'tg_device=secondfactor_browser_123' }, payload: { challenge: token, code: otp, remember: true } });
    expect((await verify(code!, 'x'.repeat(43))).statusCode).toBe(401);
    expect((await verify('000000' === code ? '111111' : '000000')).statusCode).toBe(400);
    const success = await verify(code!); expect(success.statusCode).toBe(200);
    expect((await verify(code!)).statusCode).toBe(401);
    const trusted = success.cookies.find(c => c.name.startsWith('tg_trusted_'))!;
    expect(trusted.httpOnly).toBe(true);
    const trustedLogin = () => app.inject({ method: 'POST', url: '/api/auth/login', headers: { cookie: `tg_device=secondfactor_browser_123; ${trusted.name}=${trusted.value}` }, payload: { username: a.username, password: 'secret123' } });
    expect((await trustedLogin()).json().id).toBe(a.id);
    db.prepare('UPDATE trusted_browsers SET expires_at=0 WHERE user_id=?').run(a.id);
    db.prepare('UPDATE email_codes SET created_at=0 WHERE user_id=?').run(a.id);
    expect((await trustedLogin()).json().twoFactorRequired).toBe(true);
    await a.req('DELETE', '/api/me/2fa/trusted');
    expect(db.prepare('SELECT COUNT(*) c FROM trusted_browsers WHERE user_id=?').get(a.id)).toEqual({ c: 0 });
    setMailSenderForTest(null);
  });
});

describe('AI editor', () => {
  it('uses separate text settings and refunds failed streams without exposing partial text as complete', async () => {
    const a = await account();
    db.prepare('UPDATE users SET premium_until=? WHERE id=?').run(now()+86400_000, a.id);
    const previous = { aiKey: config.aiKey, aiBaseUrl: config.aiBaseUrl, aiModel: config.aiModel };
    Object.assign(config, { aiKey: 'separate-ai-key', aiBaseUrl: 'https://text.example/v1', aiModel: 'text-editor' });
    const mock = vi.fn(async () => new Response('data: {"choices":[{"delta":{"content":"Оборвано"}}]}\n\n'));
    vi.stubGlobal('fetch', mock);
    const request = () => app.inject({ method: 'POST', url: '/api/ai/edit', headers: { cookie: a.cookie }, payload: { text: 'Превет', mode: 'fix' } });
    try {
      const broken = await request();
      expect(broken.body).toContain('"error":'); expect(broken.body).not.toContain('"done":true');
      expect(db.prepare('SELECT count FROM ai_usage WHERE user_id=?').get(a.id)).toEqual({ count: 0 });
      const call = mock.mock.calls[0] as unknown as [string, RequestInit];
      expect(call[0]).toBe('https://text.example/v1/chat/completions');
      expect(call[1].headers).toMatchObject({ Authorization: 'Bearer separate-ai-key' });
      expect(JSON.parse(call[1].body as string)).toMatchObject({ model: 'text-editor' });
      expect(JSON.parse(call[1].body as string)).not.toHaveProperty('reasoning_effort');
      mock.mockImplementationOnce(async () => new Response('data: {"choices":[{"delta":{"content":"Привет"},"finish_reason":"stop"}]}\n\n'));
      expect((await request()).body).toContain('"done":true');
      expect(db.prepare('SELECT count FROM ai_usage WHERE user_id=?').get(a.id)).toEqual({ count: 1 });
      const saved = (await a.req('POST', '/api/chats/private', { userId: a.id })).body;
      const emptyMessage = db.prepare("INSERT INTO messages(chat_id,sender_id,kind,text,created_at) VALUES (?,?,'text','',?)").run(saved.id, a.id, now());
      expect((await a.req('POST', '/api/ai/edit', { mode: 'summarize', messageId: Number(emptyMessage.lastInsertRowid) })).status).toBe(400);
      expect(mock).toHaveBeenCalledTimes(2);
    } finally { Object.assign(config, previous); vi.unstubAllGlobals(); }
  });
  it('limits total parallel requests without spending quota for rejected requests', async () => {
    const a = await account(), b = await account();
    db.prepare('UPDATE users SET premium_until=? WHERE id IN (?,?)').run(now()+86400_000, a.id, b.id);
    const previous = { aiKey: config.aiKey, aiMaxConcurrent: config.aiMaxConcurrent };
    Object.assign(config, { aiKey: 'test-key', aiMaxConcurrent: 1 });
    let finish: (response: Response) => void = () => {};
    const mock = vi.fn(() => new Promise<Response>(resolve => { finish = resolve; }));
    vi.stubGlobal('fetch', mock);
    const payload = { text: 'Превет', mode: 'fix' };
    const pending = app.inject({ method: 'POST', url: '/api/ai/edit', headers: { cookie: a.cookie }, payload }).then(r => r);
    try {
      await vi.waitFor(() => expect(mock).toHaveBeenCalledTimes(1));
      expect((await b.req('POST', '/api/ai/edit', payload)).body.error).toBe('ai_server_busy');
      expect((await a.req('POST', '/api/ai/edit', payload)).body.error).toBe('ai_busy');
      expect(db.prepare('SELECT count FROM ai_usage WHERE user_id=?').get(b.id)).toBeUndefined();
    } finally {
      finish(new Response('data: {"choices":[{"delta":{"content":"Привет"},"finish_reason":"stop"}]}\n\n'));
      await pending;
      Object.assign(config, previous); vi.unstubAllGlobals();
    }
  });
  it('enforces Premium and quotas; streams content only using transcription credentials and the requested model', async () => {
    const a = await account(); const payload = { text: 'Превет', mode: 'fix' };
    expect((await a.req('POST', '/api/ai/edit', payload)).status).toBe(403);
    db.prepare('UPDATE users SET premium_until=? WHERE id=?').run(now()+86400_000, a.id);
    expect((await a.req('POST', '/api/ai/edit', { ...payload, text: 'x'.repeat(2001) })).status).toBe(400);
    const prev = config.transcribeKey, prevBase = config.transcribeBaseUrl; config.transcribeKey = 'test-editor-key';
    config.transcribeBaseUrl = 'https://provider.example/openai/v1/audio/transcriptions';
    const mock = vi.fn(async () => new Response('data: {"choices":[{"delta":{"reasoning_content":"hidden","content":"Привет"}}]}\n\ndata: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n', { status: 200 }));
    vi.stubGlobal('fetch', mock);
    try {
      const r = await app.inject({ method: 'POST', url: '/api/ai/edit', headers: { cookie: a.cookie }, payload: { ...payload, text: 'x'.repeat(2000) } });
      expect(r.statusCode).toBe(200); expect(r.body).toContain('Привет'); expect(r.body).toContain('"done":true'); expect(r.body).not.toContain('hidden');
      const call = mock.mock.calls[0] as unknown as [string, RequestInit];
      expect(call[0]).toBe('https://provider.example/openai/v1/chat/completions');
      expect(JSON.parse(call[1].body as string).model).toBe('openai/gpt-oss-20b');
      mock.mockImplementationOnce(async () => new Response(JSON.stringify({ choices: [{ message: { content: 'Исправлено' }, finish_reason: 'stop' }] }), { headers: { 'content-type': 'application/json' } }));
      const jsonReply = await app.inject({ method: 'POST', url: '/api/ai/edit', headers: { cookie: a.cookie }, payload });
      expect(jsonReply.body).toContain('Исправлено'); expect(jsonReply.body).toContain('"done":true');
      const saved = (await a.req('POST', '/api/chats/private', { userId: a.id })).body;
      const original = 'Подробный исходный текст. '.repeat(100);
      const message = (await a.req('POST', `/api/chats/${saved.id}/messages`, { text: original })).body;
      const summary = await app.inject({ method: 'POST', url: '/api/ai/edit', headers: { cookie: a.cookie }, payload: { mode: 'summarize', messageId: message.id } });
      expect(summary.statusCode).toBe(200); expect(summary.body).toContain('Привет');
      expect((await a.req('GET', `/api/messages/${message.id}`)).body.text).toBe(original.trim());
      const outsider = await account();
      db.prepare('UPDATE users SET premium_until=? WHERE id=?').run(now()+86400_000, outsider.id);
      expect((await outsider.req('POST', '/api/ai/edit', { mode: 'summarize', messageId: message.id })).status).toBe(403);
      fs.writeFileSync(path.join(tmp, 'uploads', 'endpoint-test.ogg'), 'fixture');
      db.prepare("INSERT INTO files(id,uploader_id,kind,path,mime,size,name,created_at) VALUES ('endpoint-test',?,'voice','endpoint-test.ogg','audio/ogg',7,'fixture.ogg',?)").run(a.id, now());
      mock.mockImplementationOnce(async () => new Response(JSON.stringify({ text: 'Голосовой текст' }), { headers: { 'content-type': 'application/json' } }));
      expect(await transcribe('endpoint-test', getUserRow(a.id)!)).toEqual({ text: 'Голосовой текст' });
      expect((mock.mock.calls.at(-1) as unknown as [string])[0]).toBe('https://provider.example/openai/v1/audio/transcriptions');
      mock.mockImplementationOnce(async () => new Response('', { status: 401 }));
      const authError = await a.req('POST', '/api/ai/edit', payload);
      expect(authError.status).toBe(503); expect(authError.body.message).toContain('ключ');
      db.prepare('UPDATE ai_usage SET count=100 WHERE user_id=?').run(a.id);
      expect((await a.req('POST', '/api/ai/edit', payload)).status).toBe(429);
    } finally { config.transcribeKey = prev; config.transcribeBaseUrl = prevBase; vi.unstubAllGlobals(); }
  });
});
