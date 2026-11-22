import https from 'node:https';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { EV } from '@timba/shared';
import { buildApp } from '../src/app.js';
import { config } from '../src/config.js';
import { db, now } from '../src/db.js';
import * as realtime from '../src/realtime.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'timba-coin-reactions-'));
let app: FastifyInstance, seq = 0;
beforeAll(async () => { config.dataDir = tmp; config.adminPassword = 'adminpass'; app = await buildApp({ dbFile: ':memory:' }); });
afterAll(async () => { vi.restoreAllMocks(); await app.close(); fs.rmSync(tmp, { recursive: true, force: true }); });
async function account() {
  const username = `coins_${++seq}`;
  const res = await app.inject({ method: 'POST', url: '/api/auth/register', payload: { username, password: 'secret123', firstName: username }, remoteAddress: `10.43.0.${seq}` });
  expect(res.statusCode).toBe(200);
  const cookie = res.cookies.map(c => `${c.name}=${c.value}`).join('; ');
  const id = res.json().id as number;
  const req = async (method: string, url: string, payload?: unknown) => {
    const r = await app.inject({ method: method as 'GET', url, headers: { cookie }, payload: payload as object });
    return { status: r.statusCode, body: r.json() };
  };
  await req('GET', '/api/bank');
  db.prepare('UPDATE bank_accounts SET balance = 100 WHERE user_id = ?').run(id);
  return { id, username, cookie, req };
}
async function pair(type: 'channel' | 'private' = 'channel') {
  const author = await account(), viewer = await account();
  const chat = (await author.req('POST', `/api/chats/${type}`, type === 'channel'
    ? { title: 'Поддержка канала', memberIds: [viewer.id] }
    : { userId: viewer.id })).body;
  const message = (await author.req('POST', `/api/chats/${chat.id}/messages`, { text: 'Спасибо за поддержку' })).body;
  return { author, viewer, chat, message, endpoint: `/api/messages/${message.id}/coin-reactions` };
}
const balance = (id: number) => (db.prepare('SELECT balance FROM bank_accounts WHERE user_id = ?').get(id) as { balance: number }).balance;

describe('paid message reactions', () => {
  it('transfers whole TK, persists the leaderboard, personalizes messages and emits no private balance', async () => {
    const { author, viewer, chat, message, endpoint } = await pair();
    const spy = vi.spyOn(realtime, 'toChat');
    const initial = await viewer.req('GET', `/api/messages/${message.id}`);
    expect(initial.body.coinReactions).toEqual({ total: 0, mine: 0, contributors: 0, canSend: true });
    const result = await viewer.req('POST', endpoint, { amount: 7, requestId: randomUUID() });
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({ total: 7, mine: 7, contributors: 1, balance: 93, canSend: true, top: [{ user: { id: viewer.id }, amount: 7 }] });
    expect(balance(author.id)).toBe(107); expect(balance(viewer.id)).toBe(93);
    expect((await author.req('GET', endpoint)).body).toMatchObject({
      total: 7, mine: 0, canSend: false, balance: 107, unavailableReason: 'own_channel',
    });
    expect((await viewer.req('GET', `/api/chats/${chat.id}/messages`)).body.find((x: { id: number }) => x.id === message.id).coinReactions.mine).toBe(7);
    expect(spy).toHaveBeenCalledWith(chat.id, EV.coinReactions, {
      chatId: chat.id, messageId: message.id, userId: viewer.id, amount: 7, userTotal: 7,
      coinReactions: { total: 7, contributors: 1 },
    });
    const ops = db.prepare("SELECT user_id, kind, amount, message FROM bank_ops WHERE message = ? ORDER BY id").all(`ТК-реакция на сообщение #${message.id}`);
    expect(ops).toEqual([
      { user_id: viewer.id, kind: 'transfer_out', amount: -7, message: `ТК-реакция на сообщение #${message.id}` },
      { user_id: author.id, kind: 'transfer_in', amount: 7, message: `ТК-реакция на сообщение #${message.id}` },
    ]);
    spy.mockRestore();
  });

  it('charges an idempotency key once and rejects reuse with a different amount or message', async () => {
    const { author, viewer, chat, endpoint } = await pair();
    const requestId = randomUUID();
    const results = await Promise.all([1, 2, 3].map(() => viewer.req('POST', endpoint, { amount: 9, requestId })));
    expect(results.every(r => r.status === 200 && r.body.total === 9)).toBe(true);
    expect(balance(viewer.id)).toBe(91); expect(balance(author.id)).toBe(109);
    expect((await viewer.req('POST', endpoint, { amount: 10, requestId })).status).toBe(409);
    const other = (await author.req('POST', `/api/chats/${chat.id}/messages`, { text: 'Ещё пост' })).body;
    expect((await viewer.req('POST', `/api/messages/${other.id}/coin-reactions`, { amount: 9, requestId })).status).toBe(409);
    const again = await viewer.req('POST', endpoint, { amount: 3, requestId: randomUUID() });
    expect(again.body).toMatchObject({ total: 12, mine: 12, contributors: 1 });
    expect(again.body.top).toHaveLength(1);
  });

  it('rejects insufficient funds, invalid amounts, self reactions and non-members without charging', async () => {
    const { author, viewer, endpoint } = await pair();
    const stranger = await account();
    expect((await viewer.req('POST', endpoint, { amount: 101, requestId: randomUUID() })).body.error).toBe('insufficient_funds');
    for (const amount of [0, -1, 1.1, 1_000_001, '2']) {
      expect((await viewer.req('POST', endpoint, { amount, requestId: randomUUID() })).status).toBe(400);
    }
    expect((await viewer.req('POST', endpoint, { amount: 1, requestId: 'invalid' })).status).toBe(400);
    expect((await author.req('POST', endpoint, { amount: 1, requestId: randomUUID() })).status).toBe(403);
    expect((await stranger.req('GET', endpoint)).status).toBe(403);
    expect((await stranger.req('POST', endpoint, { amount: 1, requestId: randomUUID() })).status).toBe(403);
    expect(balance(author.id)).toBe(100); expect(balance(viewer.id)).toBe(100);
    expect((await viewer.req('GET', endpoint)).body.total).toBe(0);
  });

  it('rolls back the ledger and both balances if saving the receipt fails', async () => {
    const { author, viewer, endpoint } = await pair();
    db.exec("CREATE TEMP TRIGGER fail_coin_receipt BEFORE INSERT ON message_coin_reactions BEGIN SELECT RAISE(ABORT, 'receipt failure'); END");
    try {
      expect((await viewer.req('POST', endpoint, { amount: 7, requestId: randomUUID() })).status).toBe(500);
      expect(balance(author.id)).toBe(100); expect(balance(viewer.id)).toBe(100);
      expect((await viewer.req('GET', endpoint)).body.total).toBe(0);
    } finally { db.exec('DROP TRIGGER fail_coin_receipt'); }
  });

  it('checks hidden/expired messages and frozen bank accounts', async () => {
    const { author, viewer, message, endpoint } = await pair();
    db.prepare('UPDATE bank_accounts SET banned = 1 WHERE user_id = ?').run(viewer.id);
    expect((await viewer.req('GET', endpoint)).body).toMatchObject({ canSend: false, unavailableReason: 'bank_banned' });
    expect((await viewer.req('POST', endpoint, { amount: 1, requestId: randomUUID() })).status).toBe(403);
    db.prepare('UPDATE bank_accounts SET banned = 0 WHERE user_id = ?').run(viewer.id);
    db.prepare('UPDATE messages SET expires_at = ? WHERE id = ?').run(now() - 1, message.id);
    expect((await viewer.req('POST', endpoint, { amount: 1, requestId: randomUUID() })).status).toBe(404);
    db.prepare('UPDATE messages SET expires_at = NULL WHERE id = ?').run(message.id);
    await viewer.req('POST', '/api/messages/delete', { ids: [message.id], forAll: false });
    expect((await viewer.req('GET', endpoint)).status).toBe(404);
    expect((await viewer.req('POST', endpoint, { amount: 1, requestId: randomUUID() })).status).toBe(404);
    expect(balance(author.id)).toBe(100); expect(balance(viewer.id)).toBe(100);
  });

  it('denies direct access and AI summaries of hidden or expired messages before calling the provider', async () => {
    const { author, viewer, chat, message } = await pair('private');
    db.prepare('UPDATE users SET premium_until = ? WHERE id = ?').run(now() + 86400_000, viewer.id);
    const key = config.gigachatKey;
    const provider = vi.spyOn(https, 'request').mockImplementation(() => { throw new Error('Provider must not receive inaccessible text'); });
    config.gigachatKey = 'test';
    const assertGone = async () => {
      expect((await viewer.req('GET', `/api/messages/${message.id}`)).status).toBe(404);
      expect((await viewer.req('GET', `/api/messages/${message.id}/reactions`)).status).toBe(404);
      expect((await viewer.req('POST', '/api/ai/edit', { mode: 'summarize', messageId: message.id })).status).toBe(404);
      expect((await viewer.req('GET', `/api/chats/${chat.id}/messages`)).body.some((r: { id: number }) => r.id === message.id)).toBe(false);
      expect((await viewer.req('GET', `/api/chats/${chat.id}/search?q=${encodeURIComponent('поддержку')}`)).body.messages.some((r: { id: number }) => r.id === message.id)).toBe(false);
    };
    try {
      db.prepare('UPDATE messages SET expires_at = ? WHERE id = ?').run(now() - 1, message.id);
      await assertGone();
      db.prepare('UPDATE messages SET expires_at = NULL WHERE id = ?').run(message.id);
      await viewer.req('POST', '/api/messages/delete', { ids: [message.id], forAll: false });
      await assertGone();
      expect((await author.req('GET', `/api/messages/${message.id}`)).status).toBe(200);
      expect(provider).not.toHaveBeenCalled();
      expect(db.prepare('SELECT COUNT(*) c FROM ai_usage WHERE user_id = ?').get(viewer.id)).toEqual({ c: 0 });
    } finally { config.gigachatKey = key; provider.mockRestore(); }
  });

  it('supports channels, pays their owner and preserves disabled reactions and membership rules', async () => {
    const owner = await account(), author = await account(), supporter = await account(), stranger = await account();
    const chat = (await owner.req('POST', '/api/chats/channel', { title: 'Поддержка канала', memberIds: [author.id, supporter.id] })).body;
    expect((await owner.req('PATCH', `/api/chats/${chat.id}/members/${author.id}`, {
      role: 'admin', rights: { changeInfo: false, deleteMessages: false, banUsers: false, inviteUsers: false,
        pinMessages: false, addAdmins: false, postMessages: true, editMessages: false },
    })).status).toBe(200);
    const post = (await author.req('POST', `/api/chats/${chat.id}/messages`, { text: 'Новый выпуск' })).body;
    const endpoint = `/api/messages/${post.id}/coin-reactions`;
    const payment = { amount: 5, requestId: randomUUID() };
    expect((await supporter.req('POST', endpoint, payment)).status).toBe(200);
    expect(balance(owner.id)).toBe(105);
    expect(balance(author.id)).toBe(100);
    expect((await author.req('GET', `/api/messages/${post.id}`)).body.coinReactions.canSend).toBe(true);
    expect((await author.req('GET', endpoint)).body.canSend).toBe(true);
    expect((await author.req('POST', endpoint, { amount: 1, requestId: randomUUID() })).body)
      .toMatchObject({ total: 6, mine: 1, balance: 99 });
    expect(balance(owner.id)).toBe(106);
    expect((await owner.req('POST', endpoint, { amount: 1, requestId: randomUUID() })).status).toBe(403);
    const history = (await supporter.req('GET', '/api/bank/history')).body.items[0];
    expect(history.peer).toBe('Поддержка канала');
    expect(history).not.toHaveProperty('peer_id');
    expect(JSON.stringify(history)).not.toContain(owner.username);
    expect((await supporter.req('GET', `/api/messages/${post.id}`)).body.coinReactions.canSend).toBe(true);
    db.prepare('UPDATE chats SET reactions_enabled = 0 WHERE id = ?').run(chat.id);
    expect((await supporter.req('POST', endpoint, { amount: 1, requestId: randomUUID() })).status).toBe(403);
    expect((await supporter.req('POST', endpoint, payment)).body)
      .toMatchObject({ total: 6, canSend: false, unavailableReason: 'reactions_disabled' });
    expect(balance(owner.id)).toBe(106);
    db.prepare('UPDATE chats SET reactions_enabled = 1, is_public = 1 WHERE id = ?').run(chat.id);
    expect((await stranger.req('GET', endpoint)).body).toMatchObject({ canSend: false, unavailableReason: 'not_member' });
    expect((await stranger.req('POST', endpoint, { amount: 1, requestId: randomUUID() })).status).toBe(403);
    expect((await stranger.req('POST', `/api/chats/${chat.id}/join`)).status).toBe(200);
    expect((await stranger.req('POST', endpoint, { amount: 1, requestId: randomUUID() })).body)
      .toMatchObject({ total: 7, mine: 1, balance: 99 });
    expect(balance(owner.id)).toBe(107);
  });

  it('rejects private messages, group messages, channel comments and service messages without charging', async () => {
    const { author, viewer, chat: channel, message: post } = await pair();
    const privateChat = (await author.req('POST', '/api/chats/private', { userId: viewer.id })).body;
    const group = (await author.req('POST', '/api/chats/group', { title: 'Клуб', memberIds: [viewer.id] })).body;
    db.prepare('UPDATE chats SET comments_enabled = 1 WHERE id = ?').run(channel.id);
    const send = (chatId: number, threadId?: number) => author.req('POST', `/api/chats/${chatId}/messages`, { text: 'Проверка', threadId });
    const results = await Promise.all([send(privateChat.id), send(group.id), send(channel.id, post.id)]);
    expect(results.every(r => r.status === 200)).toBe(true);
    const service = db.prepare("INSERT INTO messages(chat_id, kind, created_at) VALUES (?, 'service', ?)").run(channel.id, now());
    const [privateMessage] = results;
    const legacyId = randomUUID();
    db.prepare('INSERT INTO message_coin_reactions(message_id,user_id,request_id,amount,created_at) VALUES (?, ?, ?, 7, ?)')
      .run(privateMessage!.body.id, viewer.id, legacyId, now());
    for (const id of [...results.map(r => r.body.id), Number(service.lastInsertRowid)]) {
      const message = await viewer.req('GET', `/api/messages/${id}`);
      expect(message.status).toBe(200);
      expect(message.body).not.toHaveProperty('coinReactions');
      const endpoint = `/api/messages/${id}/coin-reactions`;
      expect((await viewer.req('GET', endpoint)).status).toBe(404);
      expect((await viewer.req('POST', endpoint, { amount: 7, requestId: legacyId })).status).toBe(404);
    }
    expect((await viewer.req('POST', `/api/messages/${privateMessage!.body.id}/reaction`, { emoji: '❤️' })).status).toBe(200);
    expect(balance(viewer.id)).toBe(100);
    expect(balance(author.id)).toBe(100);
    expect(db.prepare('SELECT amount FROM message_coin_reactions WHERE user_id = ? AND request_id = ?').get(viewer.id, legacyId)).toEqual({ amount: 7 });
  });

  it('ranks aggregated contributions and keeps the server and message UI eligibility in sync for blocks', async () => {
    const author = await account(), a = await account(), b = await account();
    const chat = (await author.req('POST', '/api/chats/channel', { title: 'Клуб', memberIds: [a.id, b.id] })).body;
    const message = (await author.req('POST', `/api/chats/${chat.id}/messages`, { text: 'Пост' })).body;
    const endpoint = `/api/messages/${message.id}/coin-reactions`;
    for (const [sender, amount] of [[a, 2], [b, 5], [a, 4]] as const) {
      expect((await sender.req('POST', endpoint, { amount, requestId: randomUUID() })).status).toBe(200);
    }
    const leaderboard = (await b.req('GET', endpoint)).body;
    expect(leaderboard).toMatchObject({ total: 11, mine: 5, contributors: 2 });
    expect(leaderboard.top.map((r: { user: { id: number }; amount: number }) => [r.user.id, r.amount])).toEqual([[a.id, 6], [b.id, 5]]);
    db.prepare('INSERT INTO user_blocks(user_id, blocked_id, created_at) VALUES (?, ?, ?)').run(author.id, a.id, now());
    expect((await a.req('GET', endpoint)).body).toMatchObject({ canSend: false, unavailableReason: 'unavailable' });
    expect((await a.req('GET', `/api/messages/${message.id}`)).body.coinReactions.canSend).toBe(false);
    expect((await a.req('POST', endpoint, { amount: 1, requestId: randomUUID() })).status).toBe(403);
    expect(balance(a.id)).toBe(94);
    await author.req('POST', '/api/messages/delete', { ids: [message.id], forAll: true });
    expect((await b.req('POST', endpoint, { amount: 5, requestId: randomUUID() })).status).toBe(404);
    expect(db.prepare('SELECT COUNT(*) c FROM message_coin_reactions WHERE message_id = ?').get(message.id)).toEqual({ c: 0 });
    expect(balance(author.id)).toBe(111);
  });

  it('keeps infinite balances infinite and blocks unsafe recipient balances', async () => {
    const { author, viewer, endpoint } = await pair();
    db.prepare('UPDATE bank_accounts SET balance = -1 WHERE user_id = ?').run(viewer.id);
    expect((await viewer.req('POST', endpoint, { amount: 1000, requestId: randomUUID() })).body.balance).toBe(-1);
    expect(balance(author.id)).toBe(1100);
    db.prepare('UPDATE bank_accounts SET balance = ? WHERE user_id = ?').run(Number.MAX_SAFE_INTEGER, author.id);
    expect((await viewer.req('POST', endpoint, { amount: 1, requestId: randomUUID() })).status).toBe(400);
    expect(balance(author.id)).toBe(Number.MAX_SAFE_INTEGER);
    expect((await viewer.req('GET', endpoint)).body.total).toBe(1000);
  });
});
