import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { EV, GIFT_EXCHANGE_MS, type MessageDTO, type GiftAdminRelease, type GiftOwner, type GiftPreferences } from '@timba/shared';
import sharp from 'sharp';
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app.js';
import { createSession } from '../src/auth.js';
import { config } from '../src/config.js';
import { db, now } from '../src/db.js';
import { seedLegacyGiftFixtures } from './giftFixtures.js';
import { defaultGiftPreferences } from '../src/gifts/data.js';
import * as realtime from '../src/realtime.js';
import { getMessageRow, messageDTO } from '../src/serialize.js';

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'timba-gifts-api-'));
let app: FastifyInstance;
let admin: ReturnType<typeof session>;
let seq = 0;

function session(id: number) {
  const token = createSession(id, 'gifts test', '127.0.0.1');
  const req = async (method: 'GET' | 'POST' | 'DELETE', url: string, payload?: object) => {
    const res = await app.inject({ method, url, headers: { cookie: `tg_session=${token}` }, payload });
    return { status: res.statusCode, body: res.json() };
  };
  const owner: GiftOwner = { type: 'user', id };
  const operation = (payload: object, requestId = randomUUID()) =>
    req('POST', '/api/gifts/operations', { ...payload, requestId });
  return { id, owner, req, operation };
}

function account(initial = 2000) {
  const username = `gift_test_${++seq}`;
  const id = Number(db.prepare("INSERT INTO users(username, first_name, password_hash, created_at) VALUES (?, ?, 'x', ?)")
    .run(username, username, now()).lastInsertRowid);
  db.prepare('INSERT INTO bank_accounts(user_id,balance,created_at) VALUES (?,?,?)').run(id, initial, now());
  return { ...session(id), username };
}

const balance = (id: number) =>
  (db.prepare('SELECT balance FROM bank_accounts WHERE user_id = ?').get(id) as { balance: number }).balance;
const adminOp = (payload: object) => admin.req('POST', '/api/gifts/admin', { ...payload, requestId: randomUUID() });
const buy = (release: string, version: number, total: number, recipient: GiftOwner, prepay = false, greeting = '', anonymous = false) =>
  ({ action: 'buy', release, version, total, recipient, prepay, greeting, anonymous });
const settings = (owner: GiftOwner, update: Partial<GiftPreferences>) =>
  ({ action: 'preferences', owner, preferences: { ...defaultGiftPreferences, ...update } });

async function enableSales() {
  expect((await adminOp({ action: 'rollout', mode: 'all', testers: [] })).status).toBe(200);
}

async function publish(release: string, version = 1, publishedAt: number | null = null) {
  const result = await adminOp({ action: 'publication', release, expectedVersion: version, status: 'published', publishedAt });
  expect(result.status).toBe(200);
}

async function newRelease(release: string, source: string, override: Partial<GiftAdminRelease> = {}) {
  const catalog = (await admin.req('GET', '/api/gifts/admin')).body.releases as GiftAdminRelease[];
  const terms = { ...catalog.find(item => item.release === source)!, ...override };
  expect((await adminOp({ action: 'release', release, expectedVersion: null, terms })).status).toBe(200);
}

beforeEach(async () => {
  config.dataDir = temp;
  config.adminPassword = 'gift-test-admin';
  app = await buildApp({ dbFile: ':memory:' });
  seedLegacyGiftFixtures();
  const { user_id } = db.prepare('SELECT user_id FROM site_admins WHERE is_owner = 1').get() as { user_id: number };
  admin = session(user_id);
});
afterEach(async () => { await app.close(); });
afterAll(() => { fs.rmSync(temp, { recursive: true, force: true }); });

it('offers all twelve stock variants when a branded draft was saved as ordinary', async () => {
  const list = async () => (await admin.req('GET', '/api/gifts/admin')).body.releases as GiftAdminRelease[];
  const cup = (await list()).find(item => item.release === 'timba-cup')!;
  expect((await adminOp({
    action: 'release', release: cup.release, expectedVersion: cup.version,
    terms: { ...cup, supply: null, upgradePrice: null, traits: null },
  })).status).toBe(200);
  const ordinary = (await list()).find(item => item.release === cup.release)!;
  expect(ordinary.traits).toBeNull();
  expect(ordinary.presetTraits).toEqual(cup.traits);
  expect(Object.values(ordinary.presetTraits!).flat()).toHaveLength(12);
});

it('ships drafts and restricts rollout, timed publication, administration, and finite wallets', async () => {
  const tester = account();
  const other = account(-1);
  const initial = await tester.req('GET', '/api/gifts');
  expect(initial.body).toEqual({ enabled: false, items: [] });
  expect((await tester.req('GET', '/api/gifts/admin')).status).toBe(403);
  expect((await tester.operation(buy('lantern', 1, 10, tester.owner))).body.error).toBe('gift_sales_disabled');
  expect((await adminOp({ action: 'rollout', mode: 'test', testers: [tester.id] })).status).toBe(200);
  await publish('lantern', 1, now() + 60_000);
  expect((await tester.req('GET', '/api/gifts')).body).toEqual({ enabled: true, items: [] });
  await publish('lantern');
  expect((await tester.req('GET', '/api/gifts')).body.items).toHaveLength(1);
  expect((await tester.operation(buy('lantern', 1, 10, other.owner))).body.error).toBe('gift_recipient');
  expect((await other.req('GET', '/api/gifts')).body.enabled).toBe(false);
  expect((await adminOp({ action: 'rollout', mode: 'all', testers: [] })).status).toBe(200);
  expect((await other.operation(buy('lantern', 1, 10, other.owner))).body.error).toBe('gift_finite_balance');
  expect(balance(other.id)).toBe(-1);
  db.prepare('UPDATE bank_accounts SET balance = 5 WHERE user_id = ?').run(other.id);
  expect((await other.operation(buy('lantern', 1, 10, other.owner))).body).toMatchObject({ error: 'insufficient_funds', balance: 5, shortfall: 5 });
  expect(balance(other.id)).toBe(5);
});

it('sells the last copy once, replays the original receipt and rolls back a failed delivery', async () => {
  await enableSales();
  await newRelease('last-copy', 'fox', { supply: 1, buyerLimit: 1 });
  await publish('last-copy');
  const a = account(), b = account();
  const commands = [a, b].map(actor => buy('last-copy', 1, 161, actor.owner, true));
  db.exec("CREATE TEMP TRIGGER fail_gift_card BEFORE INSERT ON gift_deliveries BEGIN SELECT RAISE(ABORT, 'delivery failure'); END");
  try {
    expect((await a.operation(commands[0]!)).status).toBe(500);
    expect(balance(a.id)).toBe(2000);
    expect(db.prepare("SELECT sold FROM gift_releases WHERE id = 'last-copy'").get()).toEqual({ sold: 0 });
    expect(db.prepare("SELECT 1 FROM bank_ops WHERE user_id = ? AND kind LIKE 'gift_%'").get(a.id)).toBeUndefined();
  } finally {
    db.exec('DROP TRIGGER fail_gift_card');
  }
  const ids = [randomUUID(), randomUUID()];
  const results = await Promise.all([a, b].map((actor, i) => actor.operation(commands[i]!, ids[i]!)));
  expect(results.map(result => result.status).sort()).toEqual([200, 409]);
  const winner = results.findIndex(result => result.status === 200);
  const actor = [a, b][winner]!;
  const receipt = results[winner]!.body;
  expect(receipt).toMatchObject({ requestId: ids[winner], debited: 161, messages: [expect.any(Number)] });
  expect(await actor.operation(commands[winner]!, ids[winner])).toEqual({ status: 200, body: receipt });
  expect((await actor.operation({ ...commands[winner]!, greeting: 'different' }, ids[winner])).body.error).toBe('gift_request_conflict');
  expect(balance(actor.id)).toBe(1839);
  expect((await actor.req('GET', `/api/messages/${receipt.messages[0]}`)).body.gift.card.id).toBe(receipt.gift);
  expect((await actor.req('GET', '/api/bank/history')).body.items.map((x: { kind: string }) => x.kind)).toEqual(['gift_prepay', 'gift_buy']);
});

it('preserves purchased terms and handles the exact exchange boundary and irreversible supply', async () => {
  await enableSales();
  const a = account();
  await newRelease('timed-exchange', 'fox', { supply: 3, price: 81, upgradePrice: 82 });
  await publish('timed-exchange');
  const first = (await a.operation(buy('timed-exchange', 1, 163, a.owner, true))).body;
  const second = (await a.operation(buy('timed-exchange', 1, 163, a.owner, true))).body;
  const releases = (await admin.req('GET', '/api/gifts/admin')).body.releases as GiftAdminRelease[];
  const old = releases.find(x => x.release === 'timed-exchange')!;
  expect((await adminOp({ action: 'release', release: old.release, expectedVersion: 1,
    terms: { ...old, price: 111, upgradePrice: 112 } })).status).toBe(200);
  expect((await a.operation(buy(old.release, 1, 81, a.owner))).body.error).toBe('gift_price_changed');
  const time = now();
  db.prepare('UPDATE gift_instances SET bought_at = ? WHERE id = ?').run(time - GIFT_EXCHANGE_MS + 1, first.gift);
  db.prepare('UPDATE gift_instances SET bought_at = ? WHERE id = ?').run(time - GIFT_EXCHANGE_MS, second.gift);
  const clock = vi.spyOn(Date, 'now').mockReturnValue(time);
  try {
    expect((await a.operation({ action: 'exchange', gift: first.gift })).body.credited).toBe(64);
    expect((await a.operation({ action: 'exchange', gift: second.gift })).status).toBe(409);
  } finally {
    clock.mockRestore();
  }
  expect((await a.req('GET', `/api/gifts/inventory/${first.gift}`)).status).toBe(404);
  expect((await a.operation({ action: 'upgrade', gift: second.gift, price: 0 })).body.debited).toBe(0);
  expect((await a.operation({ action: 'exchange', gift: second.gift })).status).toBe(409);
  const third = (await a.operation(buy(old.release, 2, 111, a.owner))).body;
  expect((await a.operation({ action: 'upgrade', gift: third.gift, price: 112 })).status).toBe(200);
  const numbers = db.prepare("SELECT number FROM gift_instances WHERE release_id = 'timed-exchange' AND number IS NOT NULL ORDER BY number").all();
  expect(numbers).toEqual([{ number: 1 }, { number: 2 }]);
  expect((await a.operation(buy(old.release, 2, 111, a.owner))).body.error).toBe('gift_sold_out');
});

it('scopes private data to receipt participants, respects blocks and preferences, and moves the showcase entry', async () => {
  await enableSales();
  await publish('fox', 2);
  const a = account(), b = account(), c = account();
  await b.operation(settings(b.owner, { limited: false }));
  expect((await a.operation(buy('fox', 2, 161, b.owner, true))).body.error).toBe('gift_recipient');
  await b.operation(settings(b.owner, {}));
  await b.req('POST', `/api/users/${a.id}/block`);
  expect((await a.operation(buy('fox', 2, 161, b.owner, true))).body.error).toBe('gift_recipient');
  await b.req('DELETE', `/api/users/${a.id}/block`);
  const spy = vi.spyOn(realtime, 'toChatByViewer');
  const sent = (await a.operation(buy('fox', 2, 161, b.owner, true, 'Личное поздравление', true))).body;
  const mid = sent.messages[0];
  const delivered = (await b.req('GET', `/api/messages/${mid}`)).body.gift;
  expect(delivered).toMatchObject({ sender: { id: a.id }, greeting: 'Личное поздравление', purchasePrice: 80 });
  expect(delivered).not.toHaveProperty('debited');
  expect((await a.req('GET', `/api/messages/${mid}`)).body.gift.debited).toBe(161);
  expect((await c.req('GET', `/api/messages/${mid}`)).status).toBe(403);
  expect(messageDTO(getMessageRow(mid)!).gift).toBeUndefined();
  const serializer = spy.mock.calls.find(call => call[2] === EV.messageNew)?.[3];
  expect(serializer?.(c.id)).not.toHaveProperty('gift');
  expect(serializer?.(b.id)).toHaveProperty('gift.greeting', 'Личное поздравление');
  expect(serializer?.(b.id)).not.toHaveProperty('gift.debited');
  spy.mockRestore();

  await b.operation({ action: 'upgrade', gift: sent.gift, price: 0 });
  const upgraded = (await a.req('GET', `/api/messages/${mid}`)).body.gift;
  expect(upgraded).not.toHaveProperty('debited');
  expect(upgraded).not.toHaveProperty('purchasePrice');
  expect(upgraded.card.estimatedValue).toBeGreaterThan(161);
  const publicPath = `/api/gifts/public/${sent.gift}`;
  const hidden = (await c.req('GET', publicPath)).body;
  expect(hidden).toMatchObject({ number: expect.any(Number), traits: { model: {}, background: {}, pattern: {} } });
  expect(hidden).not.toHaveProperty('owner');
  expect(hidden).not.toHaveProperty('greeting');
  expect(hidden).not.toHaveProperty('sender');
  expect((await b.req('GET', `/api/gifts/inventory/${sent.gift}`)).body.sender.id).toBe(a.id);
  await b.operation({ action: 'display', gift: sent.gift, visible: true, pinned: true });
  expect((await c.req('GET', publicPath)).body.owner.id).toBe(b.id);
  await b.req('POST', `/api/users/${c.id}/block`);
  expect((await c.req('GET', publicPath)).body).not.toHaveProperty('owner');
  expect((await c.req('GET', `/api/gifts/showcase/user/${b.id}`)).status).toBe(404);
  await b.req('DELETE', `/api/users/${c.id}/block`);
  expect((await app.inject(publicPath)).json()).not.toHaveProperty('owner');
  const collection = randomUUID();
  await b.operation({ action: 'collection', owner: b.owner, collection, name: 'Север' });
  await b.operation({ action: 'collect', gift: sent.gift, collection, included: true });
  const shown = (await c.req('GET', `/api/gifts/showcase/user/${b.id}`)).body;
  expect(shown.items[0]).not.toHaveProperty('sender');
  expect(shown.collections).toEqual([{ id: collection, name: 'Север' }]);
  await c.operation(settings(c.owner, { collectible: false }));
  expect((await b.operation({ action: 'transfer', gift: sent.gift, recipient: c.owner })).body.error).toBe('gift_recipient');
  await c.operation(settings(c.owner, {}));
  await c.req('POST', `/api/users/${b.id}/block`);
  expect((await b.operation({ action: 'transfer', gift: sent.gift, recipient: c.owner })).body.error).toBe('gift_recipient');
  await c.req('DELETE', `/api/users/${b.id}/block`);
  expect((await b.operation({ action: 'transfer', gift: sent.gift, recipient: c.owner })).status).toBe(200);
  expect((await c.req('GET', publicPath)).body).toEqual(hidden);
  expect((await c.req('GET', `/api/gifts/inventory/${sent.gift}`)).body).toMatchObject({
    owner: { id: c.id }, collectionIds: [], visible: false, pinned: false, greeting: '',
  });
  expect((await b.req('GET', `/api/gifts/inventory/${sent.gift}`)).status).toBe(404);
  expect((await b.req('POST', '/api/messages/delete', { ids: [mid], forAll: true })).status).toBe(200);
  expect((await c.req('GET', publicPath)).body).toEqual(hidden);
});

it('limits the profile preview to public gifts with pinned gifts first, including for the owner', async () => {
  await enableSales();
  await publish('lantern');
  const sender = account(), recipient = account();
  const ids: string[] = [];
  for (let i = 0; i < 5; i++) {
    const { body: receipt } = await sender.operation(buy('lantern', 1, 10, recipient.owner, false, 'private', true));
    ids.push(receipt.gift);
    db.prepare('UPDATE gift_instances SET bought_at = ? WHERE id = ?').run(now() + i, receipt.gift);
    if (i < 4) await recipient.operation({ action: 'display', gift: receipt.gift, visible: true, pinned: i === 0 });
  }
  const path = `/api/gifts/showcase/user/${recipient.id}`;
  const preview = (await recipient.req('GET', `${path}?preview=1`)).body;
  expect(preview).toMatchObject({ mine: true, hasMore: true });
  expect(preview.items.map((item: { id: string }) => item.id)).toEqual([ids[0], ids[3], ids[2]]);
  expect(preview.items[0]).toMatchObject({ pinned: true, onSale: false });
  expect(preview.items[0]).not.toHaveProperty('greeting');
  expect(preview.items[0]).not.toHaveProperty('sender');
  expect((await sender.req('GET', `${path}?preview=1`)).body.items).toEqual(preview.items);
  const full = (await recipient.req('GET', path)).body;
  expect(full.items).toHaveLength(5);
  expect(full.items[0]).toMatchObject({ greeting: 'private', sender: { id: sender.id } });
  expect(full.items).toContainEqual(expect.objectContaining({ id: ids[4], visible: false }));
  expect((await recipient.req('GET', `${path}?collectible=1`)).body).toMatchObject({ items: [], hasMore: false });
});

it('rolls back settlement after a receipt failure and sells a repriced lot once to a third party', async () => {
  await enableSales();
  await publish('fox', 2);
  const seller = account(), a = account(), b = account(), recipient = account();
  const item = (await seller.operation(buy('fox', 2, 161, seller.owner, true))).body;
  await seller.operation({ action: 'upgrade', gift: item.gift, price: 0 });
  const list = { action: 'list', gift: item.gift, price: 38, expectedRevision: null };
  const listing = (await seller.operation(list)).body.lot;
  const showcase = `/api/gifts/showcase/user/${seller.id}?collectible=1`;
  expect((await seller.req('GET', showcase)).body.items).toMatchObject([{ id: item.gift, onSale: true, visible: false }]);
  expect((await a.req('GET', showcase)).body.items).toEqual([]);
  await seller.operation({ action: 'display', gift: item.gift, visible: true, pinned: true });
  const shown = (await a.req('GET', showcase)).body.items;
  expect(shown).toMatchObject([{ id: item.gift, onSale: true, pinned: true }]);
  expect(shown[0]).not.toHaveProperty('listing');
  expect((await seller.operation({ action: 'transfer', gift: item.gift, recipient: a.owner })).status).toBe(409);
  await seller.operation({ ...list, price: 39, expectedRevision: 1 });
  expect((await seller.req('GET', '/api/gifts/market')).body.items[0].mine).toBe(true);
  expect((await a.req('GET', '/api/gifts/market')).body.items[0]).not.toHaveProperty('mine');
  const checkout = { action: 'buyLot', lot: listing, revision: 2, price: 39, recipient: recipient.owner };
  expect((await a.operation({ ...checkout, revision: 1, price: 38 })).body.error).toBe('gift_lot_changed');
  const card = (await seller.req('GET', `/api/gifts/inventory/${item.gift}`)).body;
  expect((await a.req('GET', `/api/gifts/market?release=fox&model=${encodeURIComponent(card.traits.model.name)}&sort=number`)).body.items
    .some((lot: { id: string }) => lot.id === listing)).toBe(true);
  expect((await a.req('GET', '/api/gifts/market/filters?release=fox')).body).toMatchObject({
    releases: [{ id: 'fox', title: 'Лисий сон' }],
    traits: { model: [card.traits.model.name], background: [card.traits.background.name], pattern: [card.traits.pattern.name] },
  });
  expect((await a.req('GET', '/api/gifts/market?priceMin=40&sort=priceDesc')).body.items).toEqual([]);
  expect((await a.req('GET', '/api/gifts/market?priceMin=39&priceMax=39')).body.items).toHaveLength(1);
  expect((await a.req('GET', '/api/gifts/market?priceMin=40&priceMax=39')).status).toBe(400);
  db.exec("CREATE TEMP TRIGGER fail_gift_market BEFORE INSERT ON gift_operations BEGIN SELECT RAISE(ABORT, 'receipt failure'); END");
  try {
    expect((await a.operation(checkout)).status).toBe(500);
    expect(balance(a.id)).toBe(2000);
    expect(balance(seller.id)).toBe(1839);
    expect((await seller.req('GET', `/api/gifts/inventory/${item.gift}`)).body.listing.id).toBe(listing);
  } finally { db.exec('DROP TRIGGER fail_gift_market'); }

  const actors = [a, b];
  const ids = [randomUUID(), randomUUID()];
  const results = await Promise.all(actors.map((actor, i) => actor.operation(checkout, ids[i])));
  expect(results.map(r => r.status).sort()).toEqual([200, 409]);
  const i = results.findIndex(r => r.status === 200);
  expect(results[i]!.body).toMatchObject({ gift: item.gift, fee: 1, debited: 39 });
  expect(await actors[i]!.operation(checkout, ids[i])).toEqual(results[i]);
  expect(balance(actors[i]!.id)).toBe(1961);
  expect(balance(seller.id)).toBe(1877);
  expect((await recipient.req('GET', `/api/gifts/inventory/${item.gift}`)).body.owner.id).toBe(recipient.id);
});

it('uses the channel inventory and current owner wallet, removes listings on owner changes and keeps reads during a halt', async () => {
  await enableSales();
  await publish('fox', 2);
  const buyer = account(), owner = account(), successor = account();
  const response = await owner.req('POST', '/api/chats/channel', { title: 'Витрина канала', memberIds: [buyer.id, successor.id] });
  expect(response.status).toBe(200);
  const channel: GiftOwner = { type: 'channel', id: response.body.id };
  expect((await buyer.operation(buy('fox', 2, 80, channel))).body.error).toBe('gift_recipient');
  expect((await owner.operation(settings(channel, { channel: true, autoShow: true }))).status).toBe(200);
  const receipt = (await buyer.operation(buy('fox', 2, 80, channel))).body;
  expect((await buyer.req('GET', `/api/messages/${receipt.messages[0]}`)).body.gift).toMatchObject({ recipient: channel, debited: 80 });
  expect((await owner.req('GET', `/api/chats/${channel.id}/messages`)).body.map((row: { kind: string }) => row.kind)).toEqual(['service']);
  expect((await owner.req('GET', '/api/notifications/bank')).body).toEqual([
    expect.objectContaining({ text: expect.stringContaining('Витрина канала') }),
  ]);
  expect((await owner.operation({ action: 'upgrade', gift: receipt.gift, price: 81 })).status).toBe(200);
  expect(balance(owner.id)).toBe(1919);
  const listing = (await owner.operation({ action: 'list', gift: receipt.gift, price: 500, expectedRevision: null })).body.lot;
  expect((await owner.req('POST', `/api/chats/${channel.id}/transfer`, { userId: successor.id })).status).toBe(200);
  expect((await owner.req('GET', `/api/gifts/inventory/${receipt.gift}`)).status).toBe(404);
  expect((await successor.req('GET', `/api/gifts/inventory/${receipt.gift}`)).body).toMatchObject({
    owner: channel, visible: true, listing: null,
  });
  expect((await buyer.operation({ action: 'buyLot', lot: listing, revision: 1, price: 500, recipient: buyer.owner })).status).toBe(409);
  expect((await adminOp({ action: 'rollout', mode: 'off', testers: [] })).status).toBe(200);
  expect((await successor.operation({ action: 'list', gift: receipt.gift, price: 500, expectedRevision: null })).body.error).toBe('gift_sales_disabled');
  expect((await successor.req('GET', `/api/gifts/inventory/${receipt.gift}`)).status).toBe(200);
  expect((await buyer.req('GET', '/api/bank/history')).body.items[0].kind).toBe('gift_buy');
});

it('stores admin artwork by content hash and removes a moderated listing', async () => {
  await enableSales();
  await publish('fox', 2);
  const seller = account();
  const data = (await sharp({
    create: { width: 10, height: 10, channels: 4, background: { r: 0, g: 120, b: 220, alpha: 0.5 } },
  }).png().toBuffer()).toString('base64');
  const requestId = randomUUID();
  const upload = '/api/gifts/admin/art';
  expect((await seller.req('POST', upload, { data, requestId })).status).toBe(403);
  const first = await admin.req('POST', upload, { data, requestId });
  expect(first.status).toBe(200);
  expect(first.body.image).toMatch(/^\/api\/gifts\/art\/[0-9a-f]{64}$/);
  expect(await admin.req('POST', upload, { data, requestId })).toEqual(first);
  expect((await admin.req('POST', upload, { data: 'AAAA', requestId })).body.error).toBe('gift_request_conflict');
  expect((await admin.req('POST', upload, { data: 'AAAA', requestId: randomUUID() })).status).toBe(400);
  const served = await app.inject(first.body.image);
  expect(served.statusCode).toBe(200);
  expect(served.headers['content-type']).toBe('image/webp');
  expect((await sharp(served.rawPayload).metadata()).hasAlpha).toBe(true);
  await newRelease('uploaded-art', 'lantern', { image: first.body.image });
  await publish('uploaded-art');
  const copy = (await seller.operation(buy('uploaded-art', 1, 10, seller.owner))).body;
  expect((await seller.req('GET', `/api/gifts/inventory/${copy.gift}`)).body.image).toBe(first.body.image);

  const item = (await seller.operation(buy('fox', 2, 161, seller.owner, true))).body;
  expect((await seller.operation({ action: 'upgrade', gift: item.gift, price: 0 })).status).toBe(200);
  const list = { action: 'list', gift: item.gift, price: 25, expectedRevision: null };
  const lot = (await seller.operation(list)).body.lot;
  expect((await adminOp({ action: 'moderate', lot })).status).toBe(200);
  expect((await seller.req('GET', '/api/gifts/market')).body.items).toEqual([]);
  const replacement = (await seller.operation(list)).body.lot;
  expect(replacement).not.toBe(lot);
  expect((await seller.operation({ action: 'unlist', gift: item.gift, expectedRevision: 1 })).body.error).toBe('gift_lot_changed');
  expect((await seller.operation({ action: 'unlist', gift: item.gift, expectedRevision: 2 })).status).toBe(200);
});

it('confines attachment orders to the chat and delivers an atomic upgraded batch to selected group members', async () => {
  await enableSales();
  await publish('fox', 2);
  const payer = account(), a = account(), b = account(), observer = account(), stranger = account();
  const group = (await payer.req('POST', '/api/chats/group', { title: 'Подарки', memberIds: [a.id, b.id, observer.id] })).body;
  const getRecipients = await payer.req('GET', `/api/gifts/chat/${group.id}/recipients`);
  expect(new Set(getRecipients.body.map((party: GiftOwner) => party.id))).toEqual(new Set([a.id, b.id, observer.id]));
  const command = { action: 'buyChat', chatId: group.id, release: 'fox', version: 2, total: 322,
    recipients: [a.owner, b.owner], upgrade: true, greeting: 'Личное для каждого', anonymous: false };
  expect((await payer.operation({ ...command, recipients: [a.owner, stranger.owner] })).body.error).toBe('gift_chat_recipient');
  await b.operation(settings(b.owner, { limited: false, ordinary: false }));
  const selectable = await payer.req('GET', `/api/gifts/chat/${group.id}/recipients`);
  expect(selectable.body.find((party: GiftOwner) => party.id === b.id).accepts).toEqual(['collectible']);
  expect((await payer.req('GET', `/api/gifts/entry/user/${b.id}`)).body.accepts).toEqual(['collectible']);
  await b.operation(settings(b.owner, { collectible: false }));
  expect((await payer.operation(command)).body.error).toBe('gift_recipient');
  expect(balance(payer.id)).toBe(2000);
  expect(db.prepare("SELECT sold FROM gift_releases WHERE id = 'fox'").get()).toEqual({ sold: 0 });
  await b.operation(settings(b.owner, {}));

  const requestId = randomUUID();
  const receipt = await payer.operation(command, requestId);
  expect(receipt.body).toMatchObject({ chatId: group.id, debited: 322, messages: [expect.any(Number), expect.any(Number)] });
  expect(await payer.operation(command, requestId)).toEqual(receipt);
  expect(balance(payer.id)).toBe(1678);
  const [first, second] = receipt.body.messages;
  const fromA = (await a.req('GET', `/api/messages/${first}`)).body;
  expect(fromA.gift).toMatchObject({ greeting: 'Личное для каждого', recipient: a.owner, card: { number: 1 } });
  expect((await a.req('GET', `/api/messages/${second}`)).body).not.toHaveProperty('gift');
  expect((await observer.req('GET', `/api/messages/${first}`)).body).not.toHaveProperty('gift');
  expect((await payer.req('GET', `/api/messages/${second}`)).body.gift).toMatchObject({ recipient: b.owner, card: { number: 2 } });

  const privateChat = (await payer.req('POST', '/api/chats/private', { userId: a.id })).body;
  expect((await payer.operation({ ...command, chatId: privateChat.id, recipients: [b.owner], total: 161 })).body.error)
    .toBe('gift_chat_recipient');
  expect((await payer.operation({ ...command, chatId: privateChat.id, recipients: [a.owner], total: 161 })).body.chatId)
    .toBe(privateChat.id);
});

it('issues GiftBot invoices before charging, fulfills atomically and paginates delivery', async () => {
  await enableSales();
  await publish('fox', 2);
  const buyer = account();
  const bot = db.prepare("SELECT user_id FROM bots WHERE builtin = 'giftbot'").get() as { user_id: number };
  const chat = (await buyer.req('POST', '/api/chats/private', { userId: bot.user_id })).body;
  const findMessage = async (fragment: string) => {
    let message: MessageDTO | undefined;
    await vi.waitFor(async () => {
      const messages = (await buyer.req('GET', `/api/chats/${chat.id}/messages`)).body as MessageDTO[];
      message = messages.find(row => row.senderId === bot.user_id && row.text.includes(fragment));
      expect(message).toBeDefined();
    });
    return message!;
  };
  const send = async (text: string) => {
    expect((await buyer.req('POST', `/api/chats/${chat.id}/messages`, { text, fileIds: [] })).status).toBe(200);
  };
  const press = async (m: MessageDTO, label: string) => {
    const data = m.replyMarkup?.rows.flat().find(button => button.text.includes(label))?.callbackData;
    expect(data).toBeDefined();
    expect((await buyer.req('POST', `/api/messages/${m.id}/callback`, { data })).status).toBe(200);
  };
  await send('/start');
  await press(await findMessage('Выберите один выпуск'), 'Лисий сон');
  await findMessage('от 1 до 100');
  await send('9');
  const quote = await findMessage('Лисий сон × 9');
  expect(quote.text).toContain('1449 ТК');
  await press(quote, 'Счёт с улучшением');
  const invoice = await findMessage('Подарков: 9.');
  const invoiceId = invoice.replyMarkup?.rows[0]?.[0]?.invoiceId;
  expect(invoiceId).toBeDefined();
  const pay = () => buyer.req('POST', `/api/invoices/${invoiceId}/pay`);
  expect(balance(buyer.id)).toBe(2000);
  await press(quote, 'Выставить счёт');
  await press(quote, 'Счёт с улучшением');
  db.prepare('UPDATE bank_accounts SET balance = 100 WHERE user_id = ?').run(buyer.id);
  expect((await pay()).body.error).toBe('insufficient_funds');
  expect(balance(buyer.id)).toBe(100);
  expect(db.prepare("SELECT sold FROM gift_releases WHERE id = 'fox'").get()).toEqual({ sold: 0 });
  db.prepare('UPDATE bank_accounts SET balance = 2000 WHERE user_id = ?').run(buyer.id);
  expect((await adminOp({ action: 'publication', release: 'fox', expectedVersion: 2, status: 'paused', publishedAt: null })).status).toBe(200);
  expect((await pay()).body.error).toBe('gift_sale_closed');
  expect(balance(buyer.id)).toBe(2000);
  await publish('fox', 2);
  expect((await pay()).status).toBe(200);
  expect((await pay()).status).toBe(409);
  const summary = await findMessage('Все экземпляры улучшены');
  // Orders paid before the invoice migration have a receipt but no invoice link.
  db.prepare('UPDATE gift_bot_orders SET invoice_id = NULL WHERE invoice_id = ?').run(invoiceId);
  await press(quote, 'Счёт с улучшением');
  await press(quote, 'Выставить счёт');
  await send('/orders');
  expect((await findMessage('Мои заказы')).replyMarkup?.rows.flat().some(button => button.text === 'Лисий сон × 9')).toBe(true);
  expect(db.prepare('SELECT COUNT(*) n FROM bot_invoices WHERE bot_id = ?').get(bot.user_id)).toEqual({ n: 1 });
  await press(summary, 'Показать все подарки');
  await press(await findMessage('1 / 2'), 'Далее');
  expect((await findMessage('2 / 2')).text).toContain('Лисий сон #9');
  expect(balance(buyer.id)).toBe(551);
  const messages = (await buyer.req('GET', `/api/chats/${chat.id}/messages`)).body as MessageDTO[];
  expect(messages.filter(message => message.kind === 'gift')).toHaveLength(0);
  expect(db.prepare('SELECT COUNT(*) n FROM gift_instances WHERE buyer_id = ? AND number IS NOT NULL').get(buyer.id)).toEqual({ n: 9 });

  await send('92');
  await findMessage('Тираж распродан');
  await press(await findMessage('от 1 до 100'), '1');
  const smallQuote = await findMessage('Лисий сон × 1');
  await press(smallQuote, 'Выставить счёт');
  const smallInvoice = await findMessage('Подарков: 1.');
  expect((await buyer.req('POST', `/api/invoices/${smallInvoice.replyMarkup?.rows[0]?.[0]?.invoiceId}/pay`)).status).toBe(200);
  await findMessage('Куплено: Лисий сон × 1');
  const smallOrder = (await buyer.req('GET', `/api/chats/${chat.id}/messages`)).body as MessageDTO[];
  expect(smallOrder.filter(message => message.kind === 'gift')).toMatchObject([
    { gift: { card: { title: 'Лисий сон', number: null }, purchasedByViewer: true, debited: 80 } },
  ]);
  expect(balance(buyer.id)).toBe(471);
});

it('manages hidden and visible inventory, edits traits, and applies bulk actions without changing wallets', async () => {
  const source = account();
  const target = account();
  const stranger = account();
  const giftAdmin = account();
  const inventory = `/api/admin/users/${source.id}/gifts`;
  const targetInventory = `/api/admin/users/${target.id}/gifts`;
  const entry = `/api/gifts/entry/user/${source.id}`;
  const op = (payload: object, requestId = randomUUID()) => admin.req('POST', inventory, { ...payload, requestId });
  expect((await stranger.req('GET', inventory)).status).toBe(403);
  expect((await stranger.req('POST', inventory, {})).status).toBe(403);
  db.prepare("INSERT INTO site_admins(user_id, permissions, created_at, updated_at) VALUES (?, '{\"gifts\":true}', ?, ?)")
    .run(giftAdmin.id, now(), now());
  db.prepare("UPDATE users SET email = 'private-gifts@example.test' WHERE id = ?").run(source.id);
  expect((await giftAdmin.req('GET', `/api/admin/users?q=${source.username}`)).body)
    .toEqual([expect.objectContaining({ id: source.id, email: null })]);
  expect((await giftAdmin.req('GET', '/api/admin/users?q=private-gifts')).body).toEqual([]);
  expect((await giftAdmin.req('GET', inventory)).status).toBe(200);
  expect((await giftAdmin.req('GET', `/api/admin/users/${admin.id}/gifts`)).status).toBe(403);

  await enableSales();
  await publish('lantern');
  const bought = await source.operation(buy('lantern', 1, 10, source.owner));
  expect(bought.status).toBe(200);
  const balanceBefore = balance(source.id);
  expect(await op({ action: 'inventoryGrant', release: 'fox', version: 2, quantity: 2, upgrade: false }))
    .toMatchObject({ status: 200, body: { affected: 2 } });
  expect((await source.req('GET', entry)).body.count).toBe(3);
  expect((await stranger.req('GET', entry)).body.count).toBe(0);

  const all = { all: true, count: 3 };
  const upgrade = { action: 'inventoryBatch', selection: all, operation: { kind: 'upgrade' } };
  const requestId = randomUUID();
  const improved = await op(upgrade, requestId);
  expect(improved).toMatchObject({ status: 200, body: { affected: 2, skipped: 1 } });
  expect((await op(upgrade, requestId)).body).toEqual(improved.body);
  expect((await op({ ...upgrade, selection: { ...all, count: 2 } })).status).toBe(409);

  const collection = randomUUID();
  expect((await op({ action: 'inventoryCollection', collection, name: 'Проверка' })).status).toBe(200);
  const { items } = (await admin.req('GET', inventory)).body;
  const gift = items.find((item: { release: string }) => item.release === 'fox');
  const oldNumber = gift.number;
  const model = gift.terms.traits.model.find((trait: { key: string }) => trait.key !== gift.traits.model.key);
  expect((await op({
    action: 'inventoryEdit', gift: gift.id, visible: true, pinned: true, anonymous: true, prepaid: false,
    greeting: 'Проверка', collectionIds: [collection], listing: null,
    traits: { model: model.key, background: gift.traits.background.key, pattern: gift.traits.pattern.key },
  })).status).toBe(200);
  expect((await source.req('GET', `/api/gifts/inventory/${gift.id}`)).body).toMatchObject({
    number: oldNumber, traits: { model }, greeting: 'Проверка', pinned: true, collectionIds: [collection],
  });
  expect((await stranger.req('GET', entry)).body.count).toBe(1);

  expect((await source.operation({ action: 'list', gift: gift.id, price: 100, expectedRevision: null })).status).toBe(200);
  expect((await target.operation(settings(target.owner, { autoShow: true }))).status).toBe(200);
  const transfer = await op({ action: 'inventoryBatch', selection: all, operation: { kind: 'transfer', username: target.username } });
  expect(transfer).toMatchObject({ status: 200, body: { affected: 3, skipped: 0 } });
  expect((await admin.req('GET', inventory)).body.count).toBe(0);
  expect((await admin.req('GET', targetInventory)).body).toMatchObject({
    count: 3, items: expect.arrayContaining([expect.objectContaining({ id: gift.id, visible: true, listing: null, collectionIds: [] })]),
  });

  expect((await admin.req('POST', targetInventory, {
    requestId: randomUUID(), action: 'inventoryBatch', selection: all, operation: { kind: 'delete' },
  })).body.affected).toBe(3);
  expect((await admin.req('GET', targetInventory)).body.count).toBe(0);
  expect((await stranger.req('GET', `/api/gifts/public/${gift.id}`)).status).toBe(404);
  expect(messageDTO(getMessageRow(bought.body.messages[0])!, source.id).gift).toMatchObject({ destroyed: true, removedByAdmin: true });
  expect(balance(source.id)).toBe(balanceBefore);
  expect(balance(target.id)).toBe(2000);
});
