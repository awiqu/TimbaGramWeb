import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { type Socket, io } from 'socket.io-client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EV } from '@timba/shared';
import { buildApp } from '../src/app.js';
import { config } from '../src/config.js';
import { attachSocket } from '../src/socket.js';

let app: FastifyInstance;
let base = '';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'timba-rt-'));
const sockets: Socket[] = [];

beforeAll(async () => {
  config.dataDir = tmp;
  config.adminPassword = 'adminpass';
  app = await buildApp({ dbFile: ':memory:' });
  attachSocket(app.server);
  await app.listen({ port: 0, host: '127.0.0.1' });
  const addr = app.server.address();
  base = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;
});

afterAll(async () => {
  for (const s of sockets) s.disconnect();
  await app.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

let ipSeq = 0;
async function register(username: string) {
  const r = await app.inject({
    method: 'POST',
    url: '/api/auth/register',
    remoteAddress: `10.7.0.${++ipSeq}`,
    payload: { username, password: 'secret123', firstName: username },
  });
  expect(r.statusCode).toBe(200);
  const cookie = String(r.headers['set-cookie']).split(';')[0]!;
  const id = JSON.parse(r.body).id as number;
  const req = async (method: string, url: string, body?: unknown) => {
    const res = await app.inject({ method: method as 'GET', url, payload: body as object, headers: { cookie } });
    return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null };
  };
  const connect = async () => {
    const socket = io(base, { extraHeaders: { cookie }, transports: ['websocket'], forceNew: true });
    sockets.push(socket);
    await new Promise<void>((resolve, reject) => {
      socket.once('connect', () => resolve());
      socket.once('connect_error', reject);
    });
    return socket;
  };
  return { id, req, connect };
}

const next = <T>(s: Socket, event: string) => new Promise<T>((resolve) => s.once(event, resolve));

describe('realtime privacy', () => {
  it('does not tell channel subscribers who reacted to a post', async () => {
    const owner = await register('rt_owner');
    const fan = await register('rt_fan');
    const other = await register('rt_other');
    const ch = (await owner.req('POST', '/api/chats/channel', { title: 'Anon', memberIds: [fan.id, other.id] })).body;
    const post = (await owner.req('POST', `/api/chats/${ch.id}/messages`, { text: 'post' })).body;
    const [ownerSocket, fanSocket] = [await owner.connect(), await fan.connect()];
    const seenByOwner = next<{ userId: number; emoji: string | null; reactions: { count: number }[] }>(ownerSocket, EV.reactions);
    const seenByFan = next<{ userId: number; emoji: string | null }>(fanSocket, EV.reactions);
    await other.req('POST', `/api/messages/${post.id}/reaction`, { emoji: '🔥' });
    const ev = await seenByOwner;
    expect(ev.userId).not.toBe(other.id);
    expect(ev.emoji).toBeNull();
    expect(ev.reactions[0]!.count).toBe(1);
    expect((await seenByFan).userId).not.toBe(other.id);

    // the reactor's own tabs still learn it is theirs
    const otherSocket = await other.connect();
    const own = next<{ userId: number; emoji: string | null }>(otherSocket, EV.reactions);
    await other.req('POST', `/api/messages/${post.id}/reaction`, { emoji: '👍' });
    expect(await own).toMatchObject({ userId: other.id, emoji: '👍' });
  });

  it('does not tell channel subscribers who has read a post', async () => {
    const owner = await register('rd_owner');
    const fan = await register('rd_fan');
    const ch = (await owner.req('POST', '/api/chats/channel', { title: 'Reads', memberIds: [fan.id] })).body;
    const post = (await owner.req('POST', `/api/chats/${ch.id}/messages`, { text: 'post' })).body;
    const [ownerSocket, fanSocket] = [await owner.connect(), await fan.connect()];
    const seenByOwner = next<{ userId: number; lastReadId: number }>(ownerSocket, EV.messageRead);
    const own = next<{ userId: number; lastReadId: number }>(fanSocket, EV.messageRead);
    await fan.req('POST', `/api/chats/${ch.id}/read`, { messageId: post.id });
    expect(await seenByOwner).toMatchObject({ userId: 0, lastReadId: post.id });
    expect(await own).toMatchObject({ userId: fan.id, lastReadId: post.id });
  });

  it('does not count a peer who hides their last seen as online in a private chat', async () => {
    const a = await register('on_hidden_a');
    const b = await register('on_hidden_b');
    const pm = (await a.req('POST', '/api/chats/private', { userId: b.id })).body;
    await a.req('PUT', '/api/me/privacy', { lastSeen: 'nobody' });
    await a.connect();
    const seen = (await b.req('GET', `/api/chats/${pm.id}`)).body;
    expect(seen.peer.online).toBe(false);
    expect(seen.onlineCount).toBe(0);
  });
});
