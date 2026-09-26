import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { config } from '../src/config.js';

let app: FastifyInstance;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'timba-test-'));

beforeAll(async () => {
  config.dataDir = tmp;
  config.adminPassword = 'adminpass';
  app = await buildApp({ dbFile: ':memory:' });
});

afterAll(async () => {
  await app.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

interface Client {
  id: number;
  cookie: string;
  req: (method: string, url: string, body?: unknown) => Promise<{ status: number; body: any }>;
}

async function client(cookie: string, id: number): Promise<Client> {
  return {
    id,
    cookie,
    req: async (method, url, body) => {
      const r = await app.inject({ method: method as 'GET', url, payload: body as object, headers: { cookie } });
      return { status: r.statusCode, body: r.body ? JSON.parse(r.body) : null };
    },
  };
}

async function register(username: string): Promise<Client> {
  const r = await app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { username, password: 'secret123', firstName: username },
  });
  expect(r.statusCode).toBe(200);
  const cookie = String(r.headers['set-cookie']).split(';')[0]!;
  return client(cookie, JSON.parse(r.body).id);
}

async function login(username: string, password: string) {
  return app.inject({ method: 'POST', url: '/api/auth/login', payload: { username, password } });
}

describe('auth', () => {
  it('registers, rejects duplicates and reserved admin name', async () => {
    const a = await register('alice');
    const me = await a.req('GET', '/api/auth/me');
    expect(me.body.username).toBe('alice');
    const dup = await app.inject({ method: 'POST', url: '/api/auth/register', payload: { username: 'ALICE', password: 'secret123' } });
    expect(dup.statusCode).toBe(409);
    const adm = await app.inject({ method: 'POST', url: '/api/auth/register', payload: { username: 'admin', password: 'secret123' } });
    expect(adm.statusCode).toBe(409);
  });

  it('seeds admin account', async () => {
    const r = await login('admin', 'adminpass');
    expect(r.statusCode).toBe(200);
    expect(JSON.parse(r.body).isAdmin).toBe(true);
  });
});

describe('messaging & groups', () => {
  let owner: Client;
  let bob: Client;
  let carol: Client;
  let groupId: number;

  beforeAll(async () => {
    owner = await register('owner1');
    bob = await register('bob1');
    carol = await register('carol1');
  });

  it('private chat send / edit / delete', async () => {
    const chat = await owner.req('POST', '/api/chats/private', { userId: bob.id });
    expect(chat.status).toBe(200);
    const sent = await owner.req('POST', `/api/chats/${chat.body.id}/messages`, { text: 'hi' });
    expect(sent.body.text).toBe('hi');
    const bobChats = await bob.req('GET', '/api/chats');
    expect(bobChats.body[0].unreadCount).toBe(1);
    const edit = await bob.req('PATCH', `/api/messages/${sent.body.id}`, { text: 'hacked' });
    expect(edit.status).toBe(403);
    const ok = await owner.req('PATCH', `/api/messages/${sent.body.id}`, { text: 'hello' });
    expect(ok.body.text).toBe('hello');
    const del = await bob.req('POST', '/api/messages/delete', { ids: [sent.body.id], forAll: true });
    expect(del.status).toBe(200);
    const list = await owner.req('GET', `/api/chats/${chat.body.id}/messages`);
    expect(list.body).toHaveLength(0);
  });

  it('group roles, mute, ban', async () => {
    const g = await owner.req('POST', '/api/chats/group', { title: 'G', memberIds: [bob.id, carol.id] });
    expect(g.status).toBe(200);
    groupId = g.body.id;

    // member without rights cannot kick
    expect((await bob.req('POST', `/api/chats/${groupId}/members/${carol.id}/kick`)).status).toBe(403);

    // promote bob without ban rights -> still cannot ban
    await owner.req('PATCH', `/api/chats/${groupId}/members/${bob.id}`, {
      role: 'admin',
      rights: { changeInfo: true, deleteMessages: true, banUsers: false, inviteUsers: true, pinMessages: true, addAdmins: false },
    });
    expect((await bob.req('POST', `/api/chats/${groupId}/members/${carol.id}/ban`, {})).status).toBe(403);
    // admin cannot act on owner
    expect((await bob.req('POST', `/api/chats/${groupId}/members/${owner.id}/kick`)).status).toBe(403);

    // muted user cannot write
    await owner.req('POST', `/api/chats/${groupId}/members/${carol.id}/mute`, { until: null });
    expect((await carol.req('POST', `/api/chats/${groupId}/messages`, { text: 'x' })).status).toBe(403);
    await owner.req('POST', `/api/chats/${groupId}/members/${carol.id}/unmute`);
    expect((await carol.req('POST', `/api/chats/${groupId}/messages`, { text: 'x' })).status).toBe(200);

    // banned user is removed and cannot rejoin
    await owner.req('POST', `/api/chats/${groupId}/members/${carol.id}/ban`, {});
    expect((await carol.req('GET', `/api/chats/${groupId}`)).status).toBe(403);
    const token = (await owner.req('GET', `/api/chats/${groupId}`)).body.inviteToken;
    expect((await carol.req('POST', `/api/invite/${token}`)).status).toBe(403);
    await owner.req('DELETE', `/api/chats/${groupId}/bans/${carol.id}`);
    expect((await carol.req('POST', `/api/invite/${token}`)).status).toBe(200);
  });

  it('public groups can be joined and found', async () => {
    const g = await owner.req('POST', '/api/chats/group', { title: 'Public', isPublic: true, publicUsername: 'pubgroup' });
    const found = await carol.req('GET', '/api/search?q=pubgr');
    expect(found.body.groups.map((x: { id: number }) => x.id)).toContain(g.body.id);
    expect((await carol.req('POST', `/api/chats/${g.body.id}/join`)).status).toBe(200);
    const taken = await bob.req('POST', '/api/chats/group', { title: 'Dup', isPublic: true, publicUsername: 'pubgroup' });
    expect(taken.status).toBe(409);
  });

  it('global admin has owner rights and can ban / enable maintenance', async () => {
    const r = await login('admin', 'adminpass');
    const admin = await client(String(r.headers['set-cookie']).split(';')[0]!, JSON.parse(r.body).id);
    expect((await admin.req('POST', `/api/chats/${groupId}/members/${bob.id}/kick`)).status).toBe(200);
    expect((await bob.req('GET', '/api/admin/stats')).status).toBe(403);

    await admin.req('POST', `/api/admin/users/${carol.id}/ban`, { reason: 'spam' });
    const me = await carol.req('GET', '/api/chats');
    expect(me.status).toBe(403);
    expect(me.body.error).toBe('banned');
    expect((await login('carol1', 'secret123')).statusCode).toBe(403);
    await admin.req('POST', `/api/admin/users/${carol.id}/unban`);
    expect((await carol.req('GET', '/api/chats')).status).toBe(200);

    await admin.req('PUT', '/api/admin/settings', { maintenance: true });
    expect((await bob.req('GET', '/api/chats')).status).toBe(503);
    expect((await admin.req('GET', '/api/chats')).status).toBe(200);
    await admin.req('PUT', '/api/admin/settings', { maintenance: false });
    expect((await bob.req('GET', '/api/chats')).status).toBe(200);
  });

  it('global admin can moderate group owners and take ownership', async () => {
    const r = await login('admin', 'adminpass');
    const admin = await client(String(r.headers['set-cookie']).split(';')[0]!, JSON.parse(r.body).id);
    const dave = await register('dave1');
    const erin = await register('erin1');
    const g = (await dave.req('POST', '/api/chats/group', { title: 'Dave group', memberIds: [erin.id] })).body;

    // mute and ban the owner -> ownership passes to erin
    expect((await admin.req('POST', `/api/chats/${g.id}/members/${dave.id}/mute`, { until: null })).status).toBe(200);
    expect((await admin.req('POST', `/api/chats/${g.id}/members/${dave.id}/ban`, {})).status).toBe(200);
    const info = (await erin.req('GET', `/api/chats/${g.id}`)).body;
    expect(info.ownerId).toBe(erin.id);
    expect(info.me.role).toBe('owner');

    // admin takes ownership without being a member
    expect((await admin.req('POST', `/api/chats/${g.id}/transfer`, { userId: admin.id })).status).toBe(200);
    const after = (await admin.req('GET', `/api/chats/${g.id}`)).body;
    expect(after.ownerId).toBe(admin.id);
    expect(after.me.isMember).toBe(true);
    const members = (await admin.req('GET', `/api/chats/${g.id}/members`)).body as { user: { id: number }; role: string }[];
    expect(members.find((m) => m.user.id === erin.id)?.role).toBe('admin');

    // regular users still cannot touch the owner
    expect((await erin.req('POST', `/api/chats/${g.id}/members/${admin.id}/kick`)).status).toBe(403);
  });

  it('enforces upload size limit', async () => {
    const r = await login('admin', 'adminpass');
    const admin = await client(String(r.headers['set-cookie']).split(';')[0]!, JSON.parse(r.body).id);
    await admin.req('PUT', '/api/admin/settings', { maxUploadMb: 1 });
    const boundary = '----x';
    const big = Buffer.alloc(1024 * 1024 + 10, 1);
    const payload = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="a.bin"\r\nContent-Type: application/octet-stream\r\n\r\n`),
      big,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    const res = await app.inject({
      method: 'POST',
      url: '/api/files',
      payload,
      headers: { cookie: owner.cookie, 'content-type': `multipart/form-data; boundary=${boundary}` },
    });
    expect(res.statusCode).toBe(413);

    const small = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="a.txt"\r\nContent-Type: text/plain\r\n\r\n`),
      Buffer.from('hello'),
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    const ok = await app.inject({
      method: 'POST',
      url: '/api/files',
      payload: small,
      headers: { cookie: owner.cookie, 'content-type': `multipart/form-data; boundary=${boundary}` },
    });
    expect(ok.statusCode).toBe(200);
    expect(JSON.parse(ok.body).kind).toBe('file');
    await admin.req('PUT', '/api/admin/settings', { maxUploadMb: 100 });
  });
});
