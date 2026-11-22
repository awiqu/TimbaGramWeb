import { timbaDrafts } from './timbaDrafts.js';
import { createHash, randomInt, randomUUID } from 'node:crypto';
import {
  EV, GIFT_EXCHANGE_MS, GIFT_KINDS, GIFT_MAX_ORDER, GIFT_MAX_PRICE, GIFT_PAGE_SIZE as PAGE, GIFT_TRAIT_KINDS,
  type BankOpKind, type GiftAdminRelease, type GiftCatalogItem, type GiftCommand,
  type GiftEntryDTO, type GiftKind, type GiftMarketFiltersDTO, type GiftMarketQuery, type GiftOwner, type GiftParty, type GiftPreferences, type GiftReceipt,
  type GiftRecipient, type GiftReleaseTerms, type GiftShowcaseDTO, type OwnedGiftDTO, type PublicGiftDTO,
} from '@timba/shared';
import { addOp, move, requireActive } from '../bank/bank.js';
import { decryptText, encryptText } from '../crypt.js';
import { db, now } from '../db.js';
import { badRequest, conflict, forbidden, HttpError, notFound } from '../errors.js';
import { notify } from '../notifications.js';
import { assertSlowMode, canView, getChat, getMember, isChatBanned, membership, requireView, type ChatRow } from '../permissions.js';
import { joinChat, toAll, toUser } from '../realtime.js';
import { displayName, getMessageRow, getUserRow, isBlockedBy, messageDTO, type UserRow } from '../serialize.js';
import { broadcastChat, getOrCreatePrivate } from '../services/chats.js';
import { assertNotBlocked, insertMessage, publishMessage } from '../services/messages.js';
import { txt } from '../strings.js';
import {
  defaultGiftPreferences, giftCard, giftQuery, giftRollout, listingDTO, releaseQuery,
  type GiftRow, type ListingRow, type ReleaseRow,
} from './data.js';

type Action = GiftReceipt['action'];
type ReceiptData = Omit<GiftReceipt, 'requestId' | 'action' | 'createdAt'>;
interface ProfileRow { id: number; user_id: number | null; chat_id: number | null; preferences: string }
interface OwnerInfo { owner: GiftOwner; party: GiftParty; manager: UserRow | undefined }
type Effect = () => void;

const stock = (row: ReleaseRow): GiftReleaseTerms => JSON.parse(row.terms) as GiftReleaseTerms;

export function giftSalesEnabled(user: UserRow) {
  const { mode, testers } = giftRollout();
  return !user.is_banned && !user.is_bot && (mode === 'all' || (mode === 'test' && testers.includes(user.id)));
}

export function releaseRow(release: string) {
  return db.prepare(releaseQuery + ' WHERE r.id = ?').get(release) as ReleaseRow | undefined;
}

function catalogItem(r: ReleaseRow, user: UserRow): GiftCatalogItem {
  const terms = stock(r);
  const bought = terms.buyerLimit === null ? 0 : (db.prepare(
    'SELECT COUNT(*) AS count FROM gift_instances WHERE release_id = ? AND buyer_id = ?',
  ).get(r.id, user.id) as { count: number }).count;
  return {
    ...terms, release: r.id, version: r.active_version,
    remaining: terms.supply === null ? null : terms.supply - r.sold,
    buyerRemaining: terms.buyerLimit === null ? null : Math.max(0, terms.buyerLimit - bought),
  };
}

export function giftCatalog(user: UserRow) {
  const enabled = giftSalesEnabled(user);
  const rows = db.prepare(releaseQuery + " WHERE r.status = 'published' AND r.published_at <= ? ORDER BY r.published_at, r.rowid")
    .all(now()) as ReleaseRow[];
  return { enabled, items: rows.map(r => catalogItem(r, user)) };
}

export function allGiftReleases(user: UserRow): GiftAdminRelease[] {
  const rows = db.prepare(releaseQuery + ' ORDER BY r.rowid').all() as ReleaseRow[];
  return rows.map(r => {
    const item = catalogItem(r, user);
    const presetTraits = r.status === 'draft' && !item.traits
      ? timbaDrafts.find(draft => draft.id === item.release)?.terms.traits
      : undefined;
    return { ...item, status: r.status, publishedAt: r.published_at, sold: r.sold, ...(presetTraits && { presetTraits }) };
  });
}

export function ownerInfo(owner: GiftOwner): OwnerInfo | undefined {
  if (owner.type === 'channel') {
    const chat = getChat(owner.id);
    if (!chat || chat.type !== 'channel') return;
    return {
      owner, manager: chat.owner_id ? getUserRow(chat.owner_id) : undefined,
      party: { ...owner, name: chat.title, username: chat.public_username },
    };
  }
  const user = getUserRow(owner.id);
  if (!user || user.is_bot || user.is_banned) return;
  return { owner, manager: user, party: { ...owner, name: displayName(user), username: user.username } };
}

const blocked = (a: number, b: number) => a !== b && (isBlockedBy(a, b) || isBlockedBy(b, a));

function canViewOwner(info: OwnerInfo, viewer?: UserRow) {
  if (!viewer || (info.manager && blocked(viewer.id, info.manager.id))) return false;
  if (info.owner.type === 'user') return true;
  const chat = getChat(info.owner.id)!;
  return !isChatBanned(chat.id, viewer.id) && canView(chat, viewer);
}

export function profileFor(owner: GiftOwner, create: true): ProfileRow;
export function profileFor(owner: GiftOwner, create?: false): ProfileRow | undefined;
export function profileFor(owner: GiftOwner, create = false): ProfileRow | undefined {
  const column = owner.type === 'user' ? 'user_id' : 'chat_id';
  if (create) db.prepare(`INSERT OR IGNORE INTO gift_profiles (${column}, preferences) VALUES (?, ?)`)
    .run(owner.id, JSON.stringify(defaultGiftPreferences));
  return db.prepare(`SELECT * FROM gift_profiles WHERE ${column} = ?`).get(owner.id) as ProfileRow | undefined;
}

export const prefs = (profile: ProfileRow | undefined): GiftPreferences =>
  profile ? JSON.parse(profile.preferences) as GiftPreferences : defaultGiftPreferences;

function infoFromProfile(profileId: number | null) {
  if (profileId === null) return;
  const profile = db.prepare('SELECT * FROM gift_profiles WHERE id = ?').get(profileId) as ProfileRow | undefined;
  if (!profile) return;
  const owner: GiftOwner = profile.user_id !== null ? { type: 'user', id: profile.user_id } : { type: 'channel', id: profile.chat_id! };
  return ownerInfo(owner);
}

function acceptedGiftKinds(owner: GiftOwner, viewerId: number, preferences: GiftPreferences): GiftKind[] {
  if (owner.type === 'channel') return preferences.channel ? [...GIFT_KINDS] : [];
  return GIFT_KINDS.filter(kind => owner.id === viewerId || preferences[kind]);
}

function receives(owner: GiftOwner, actor: UserRow, kind: GiftKind) {
  const info = ownerInfo(owner);
  if (!info?.manager || !canViewOwner(info, actor) || !giftSalesEnabled(info.manager)) {
    throw forbidden(txt.gifts.recipient, 'gift_recipient');
  }
  const preferences = prefs(profileFor(owner));
  if (!acceptedGiftKinds(owner, actor.id, preferences).includes(kind)) throw forbidden(txt.gifts.recipient, 'gift_recipient');
  return info as OwnerInfo & { manager: UserRow };
}

export function findGiftRecipient(raw: string, viewer: UserRow): GiftParty {
  const username = raw.toLowerCase().replace(/^@/, '');
  const user = db.prepare('SELECT id FROM users WHERE username = ? COLLATE NOCASE').get(username) as { id: number } | undefined;
  const chat = db.prepare("SELECT id FROM chats WHERE type = 'channel' AND public_username = ? COLLATE NOCASE").get(username) as { id: number } | undefined;
  const info = user ? ownerInfo({ type: 'user', id: user.id }) : chat ? ownerInfo({ type: 'channel', id: chat.id }) : undefined;
  if (!info || !canViewOwner(info, viewer)) throw notFound(txt.gifts.recipient);
  return info.party;
}

function senderParty(id: number | null, viewer: UserRow) {
  if (id === null) return;
  const sender = ownerInfo({ type: 'user', id });
  if (sender && canViewOwner(sender, viewer)) return sender.party;
}

function entryFor(info: OwnerInfo, viewer: UserRow, profile: ProfileRow | undefined) {
  const accepts = giftSalesEnabled(viewer) && info.manager && giftSalesEnabled(info.manager)
    ? acceptedGiftKinds(info.owner, viewer.id, prefs(profile)) : [];
  return {
    owner: info.party, mine: info.manager?.id === viewer.id, canSend: !!accepts.length, accepts,
  };
}

export function giftEntry(owner: GiftOwner, viewer: UserRow): GiftEntryDTO {
  const info = ownerInfo(owner);
  if (!info || !canViewOwner(info, viewer)) throw notFound(txt.gifts.recipient);
  const profile = profileFor(owner);
  const entry = entryFor(info, viewer, profile);
  const counts = profile && db.prepare(`SELECT count(*) AS total, count(*) FILTER (WHERE visible = 1) AS visible
    FROM gift_instances WHERE profile_id = ? AND destroyed_at IS NULL`).get(profile.id) as { total: number; visible: number } | undefined;
  return { ...entry, hasVisible: !!counts?.visible, count: (entry.mine ? counts?.total : counts?.visible) ?? 0 };
}

export function giftShowcase(
  owner: GiftOwner, user: UserRow, offset: number, collection?: string, preview = false, collectible = false,
): GiftShowcaseDTO {
  const info = ownerInfo(owner);
  if (!info || !canViewOwner(info, user)) throw notFound(txt.gifts.recipient);
  const profile = profileFor(owner);
  const { mine, canSend } = entryFor(info, user, profile);
  const includePrivate = mine && !preview;
  const limit = preview ? 3 : PAGE;
  const preferences = prefs(profile);
  const collections = db.prepare(`SELECT c.id, c.name FROM gift_collections c WHERE c.profile_id = ? AND
    (? OR EXISTS(SELECT 1 FROM gift_collection_items ci JOIN gift_instances i ON i.id = ci.gift_id
                 WHERE ci.collection_id = c.id AND i.visible = 1 AND i.destroyed_at IS NULL)) ORDER BY c.name, c.id`)
    .all(profile?.id ?? null, Number(includePrivate)) as GiftShowcaseDTO['collections'];
  const rows = db.prepare(giftQuery + ` WHERE i.profile_id = ? AND i.destroyed_at IS NULL AND (? OR i.visible = 1)
    AND (? = 0 OR i.number IS NOT NULL)
    AND (? IS NULL OR EXISTS(SELECT 1 FROM gift_collection_items ci
      WHERE ci.gift_id = i.id AND ci.collection_id = ? AND EXISTS(
        SELECT 1 FROM gift_collections c WHERE c.id = ci.collection_id AND c.profile_id = i.profile_id)))
    ORDER BY i.pinned DESC, i.bought_at DESC, i.id LIMIT ? OFFSET ?`)
    .all(profile?.id ?? null, Number(includePrivate), Number(collectible), collection ?? null, collection ?? null, limit + 1, offset) as GiftRow[];
  return {
    mine, owner: info.party, canSend, ...(mine ? { preferences } : {}), collections,
    items: rows.slice(0, limit).map(row => includePrivate ? ownedGift(row, info.party, user.id) : {
      ...giftCard(row), sender: row.anonymous ? undefined : senderParty(row.sender_id, user),
      pinned: !!row.pinned, onSale: row.number !== null && !!listingFor(row.id),
    }),
    hasMore: rows.length > limit,
  };
}

export function ownedGift(gift: GiftRow, owner: GiftParty, sellerId: number): OwnedGiftDTO {
  const terms = JSON.parse(gift.terms) as GiftReleaseTerms;
  const collectible = gift.number !== null;
  const card = giftCard(gift);
  const listing = listingFor(gift.id);
  const collectionIds = (db.prepare('SELECT collection_id FROM gift_collection_items WHERE gift_id = ?')
    .all(gift.id) as { collection_id: string }[]).map(row => row.collection_id);
  const sender = gift.sender_id === null ? undefined : getUserRow(gift.sender_id);
  return {
    ...card, owner, sender: sender ? {
      type: 'user', id: sender.id, name: displayName(sender), username: sender.username,
    } : undefined,
    visible: !!gift.visible, pinned: !!gift.pinned, onSale: !!listing, anonymous: !!gift.anonymous, collectionIds,
    greeting: decryptText(gift.greeting),
    upgradePrice: collectible ? null : gift.prepaid ? 0 : terms.upgradePrice,
    exchangeValue: collectible || now() >= gift.bought_at + GIFT_EXCHANGE_MS ? null : Math.floor(terms.price * 4 / 5),
    exchangeUntil: gift.bought_at + GIFT_EXCHANGE_MS,
    listing: listing && listing.seller_id === sellerId ? listingDTO(listing, card) : null,
  };
}

function getGift(id: string) {
  return db.prepare(giftQuery + ' WHERE i.id = ? AND i.destroyed_at IS NULL').get(id) as GiftRow | undefined;
}

export function giftDetails(id: string, viewer: UserRow) {
  const { gift, info } = requireOwnedGift(id, viewer);
  return ownedGift(gift, info.party, viewer.id);
}

export function publicGift(id: string, viewer?: UserRow): PublicGiftDTO {
  const gift = getGift(id);
  if (!gift?.number) throw notFound(txt.gifts.giftNotFound);
  const owner = gift.visible ? infoFromProfile(gift.profile_id) : undefined;
  return { ...giftCard(gift), ...(owner && canViewOwner(owner, viewer) ? { owner: owner.party } : {}) };
}

export const listingFor = (gift: string) =>
  db.prepare('SELECT * FROM gift_listings WHERE gift_id = ?').get(gift) as ListingRow | undefined;

export function giftMarket(query: GiftMarketQuery, viewer: UserRow) {
  const orders = { price: 'l.price, l.id', priceDesc: 'l.price DESC, l.id', number: 'i.number, l.id', recent: 'l.updated_at DESC, l.id' };
  const sql = `SELECT i.*, v.terms, l.id AS lot, l.price, l.revision, l.updated_at, l.seller_id
    FROM gift_listings l JOIN gift_instances i ON i.id = l.gift_id
    JOIN gift_release_versions v ON v.release_id = i.release_id AND v.version = i.version
    WHERE (? IS NULL OR i.release_id = ?)
      AND (? IS NULL OR json_extract(i.traits, '$.model.name') = ? COLLATE NOCASE)
      AND (? IS NULL OR json_extract(i.traits, '$.background.name') = ? COLLATE NOCASE)
      AND (? IS NULL OR json_extract(i.traits, '$.pattern.name') = ? COLLATE NOCASE)
      AND l.price >= ? AND l.price <= ?
    ORDER BY ${orders[query.sort]} LIMIT ? OFFSET ?`;
  const filters = [query.release, query.model, query.background, query.pattern].flatMap(value => [value ?? null, value ?? null]);
  const rows = db.prepare(sql).all(...filters, query.priceMin ?? 1, query.priceMax ?? GIFT_MAX_PRICE, PAGE + 1, query.offset) as
    (GiftRow & Omit<ListingRow, 'id' | 'gift_id'> & { lot: string })[];
  return {
    items: rows.slice(0, PAGE).map(row => ({
      ...listingDTO({ ...row, id: row.lot, gift_id: row.id }, giftCard(row)),
      ...(row.seller_id === viewer.id ? { mine: true } : {}),
    })),
    hasMore: rows.length > PAGE,
  };
}

export function giftMarketFilters(release?: string): GiftMarketFiltersDTO {
  const releases = db.prepare(`
    SELECT DISTINCT i.release_id AS id, json_extract(active.terms, '$.title') AS title
    FROM gift_listings l JOIN gift_instances i ON i.id = l.gift_id
    JOIN gift_releases r ON r.id = i.release_id
    JOIN gift_release_versions active ON active.release_id = r.id AND active.version = r.active_version
    ORDER BY title, id
  `).all() as GiftMarketFiltersDTO['releases'];
  const rows = db.prepare(`
    SELECT DISTINCT json_extract(i.traits, '$.model.name') AS model,
      json_extract(i.traits, '$.background.name') AS background, json_extract(i.traits, '$.pattern.name') AS pattern
    FROM gift_listings l JOIN gift_instances i ON i.id = l.gift_id
    WHERE (? IS NULL OR i.release_id = ?)
  `).all(release ?? null, release ?? null) as Record<(typeof GIFT_TRAIT_KINDS)[number], string | null>[];
  const names = (kind: (typeof GIFT_TRAIT_KINDS)[number]) =>
    [...new Set(rows.flatMap(row => row[kind] ? [row[kind]] : []))].sort((a, b) => a.localeCompare(b, 'ru'));
  return { releases, traits: { model: names('model'), background: names('background'), pattern: names('pattern') } };
}

const fingerprintOf = (action: Action, payload: unknown) =>
  createHash('sha256').update(JSON.stringify([action, payload])).digest('hex');

function receiptByFingerprint(user: UserRow, requestId: string, fingerprint: string): GiftReceipt | undefined {
  const previous = db.prepare('SELECT fingerprint, receipt FROM gift_operations WHERE actor_id = ? AND request_id = ?')
    .get(user.id, requestId) as { fingerprint: string; receipt: string } | undefined;
  if (!previous) return;
  if (previous.fingerprint !== fingerprint) throw conflict(txt.gifts.requestConflict, 'gift_request_conflict');
  return JSON.parse(previous.receipt) as GiftReceipt;
}

export function replayGiftReceipt(user: UserRow, requestId: string, action: Action, payload: unknown) {
  return receiptByFingerprint(user, requestId, fingerprintOf(action, payload));
}

export function mutateGift(
  user: UserRow, requestId: string, action: Action, payload: unknown,
  apply: (createdAt: number, after: Effect[]) => ReceiptData,
  afterCommit?: Effect[],
): GiftReceipt {
  const fingerprint = fingerprintOf(action, payload);
  const effects: Effect[] = [];
  const receipt = db.transaction((): GiftReceipt => {
    const previous = receiptByFingerprint(user, requestId, fingerprint);
    if (previous) return previous;
    const createdAt = now();
    const result = { requestId, action, createdAt, ...apply(createdAt, effects) };
    db.prepare('INSERT INTO gift_operations(actor_id, request_id, fingerprint, receipt) VALUES (?, ?, ?, ?)')
      .run(user.id, requestId, fingerprint, JSON.stringify(result));
    return result;
  }).immediate();
  if (afterCommit) afterCommit.push(...effects);
  else for (const effect of effects) effect();
  return receipt;
}

function requireOwnedGift(id: string, viewer: UserRow) {
  const gift = getGift(id);
  const info = gift && infoFromProfile(gift.profile_id);
  if (!gift || !info || info.manager?.id !== viewer.id) throw notFound(txt.gifts.giftNotFound);
  return { gift, info };
}

function requireManager(owner: GiftOwner, viewer: UserRow) {
  const info = ownerInfo(owner);
  if (!info || info.manager?.id !== viewer.id) throw forbidden();
  return profileFor(owner, true);
}

function finiteBalance(user: UserRow) {
  const { balance } = requireActive(user);
  if (!Number.isSafeInteger(balance) || balance < 0) throw forbidden(txt.gifts.finite, 'gift_finite_balance');
  return balance;
}

function accountChange(user: UserRow, amount: number, kind: BankOpKind, title: string) {
  const balance = finiteBalance(user);
  if (balance + amount < 0) throw new HttpError(400, 'insufficient_funds', txt.bank.insufficient,
    { balance, shortfall: -amount - balance });
  if (!Number.isSafeInteger(balance + amount)) throw badRequest(txt.bank.balanceOverflow);
  move(user.id, amount);
  addOp(user.id, kind, amount, null, title);
}

function deliver(id: string, actor: UserRow, to: OwnerInfo & { manager: UserRow },
  kind: 'buy' | 'buyLot' | 'transfer', greeting: string, after: Effect[], debited: number | null = null,
  context?: { chat: ChatRow; sender?: UserRow }) {
  const peer = to.owner.type === 'channel' ? actor : to.manager;
  const chat = context?.chat ?? getOrCreatePrivate(actor, peer, false);
  const sender = context?.sender ?? actor;
  const title = giftCard(getGift(id)!).title;
  const row = insertMessage(chat, sender, { kind: 'gift', text: chat.type === 'group' ? txt.gifts.event : txt.gifts.message(title), files: [] });
  const viewers = [...new Set([actor.id, peer.id])];
  db.prepare('INSERT INTO gift_deliveries(message_id, gift_id, viewers, recipient, kind, greeting, debited) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(row.id, id, JSON.stringify(viewers), JSON.stringify(to.party), kind, encryptText(greeting), debited);
  after.push(() => {
    if (chat.type === 'private' && !context) {
      for (const uid of viewers) joinChat(uid, chat.id);
      broadcastChat(chat.id);
    }
    publishMessage(chat, sender, row);
    if (to.owner.type === 'channel' || chat.type === 'group') {
      notify('bank', to.manager.id, to.owner.type === 'channel' ? txt.gifts.channelReceived(title, to.party.name) : txt.gifts.message(title),
        null, `/c/${to.owner.type === 'channel' ? to.owner.id : chat.id}`);
    }
  });
  return { messages: [row.id], chatId: chat.id };
}

export function invalidate(after: Effect[], users: number[], isPublic = false, wallets: number[] = []) {
  after.push(() => {
    for (const user of new Set(users)) toUser(user, EV.giftsUpdate, wallets.includes(user) ? { balanceChanged: true } : {});
    if (isPublic) toAll(EV.giftsUpdate, {});
  });
}

export function updateDeliveryCards(gift: string, after: Effect[]) {
  after.push(() => {
    const deliveries = db.prepare('SELECT message_id, viewers FROM gift_deliveries WHERE gift_id = ?')
      .all(gift) as { message_id: number; viewers: string }[];
    for (const delivery of deliveries) {
      const message = getMessageRow(delivery.message_id);
      if (!message || (message.expires_at !== null && message.expires_at <= now())) continue;
      for (const viewer of JSON.parse(delivery.viewers) as number[]) {
        if (!getMember(message.chat_id, viewer) || isChatBanned(message.chat_id, viewer)) continue;
        if (db.prepare('SELECT 1 FROM message_hidden WHERE message_id = ? AND user_id = ?').get(message.id, viewer)) continue;
        toUser(viewer, EV.messageEdit, messageDTO(message, viewer));
      }
    }
  });
}

function moveGift(gift: GiftRow, to: GiftOwner, sender: number, greeting = '', anonymous = true) {
  const target = profileFor(to, true);
  db.prepare('UPDATE gift_instances SET profile_id = ?, sender_id = ?, anonymous = ?, greeting = ? WHERE id = ?')
    .run(target.id, sender, Number(anonymous), encryptText(greeting), gift.id);
  const show = prefs(target).autoShow;
  if (show) db.prepare('UPDATE gift_instances SET visible = 1 WHERE id = ?').run(gift.id);
  return show;
}

function requireGiftChat(chatId: number, user: UserRow) {
  const chat = requireView(chatId, user);
  const me = membership(chat, user);
  if (!me.isMember || me.isBanned || (chat.type !== 'channel' && !me.canSend)) throw forbidden(txt.gifts.chatRecipient);
  return chat;
}

function privateRecipient(chat: ChatRow, viewer: UserRow): GiftOwner {
  const peer = db.prepare('SELECT user_id FROM chat_members WHERE chat_id = ? AND user_id <> ? LIMIT 1')
    .get(chat.id, viewer.id) as { user_id: number } | undefined;
  return { type: 'user', id: peer?.user_id ?? viewer.id };
}

function assertChatRecipient(chat: ChatRow, user: UserRow, recipient: GiftOwner) {
  const allowed = chat.type === 'channel' ? recipient.type === 'channel' && recipient.id === chat.id
    : chat.type === 'group' ? recipient.type === 'user' && recipient.id !== user.id &&
      !!getMember(chat.id, recipient.id) && !isChatBanned(chat.id, recipient.id)
      : recipient.type === 'user' && recipient.id === privateRecipient(chat, user).id;
  if (!allowed) throw forbidden(txt.gifts.chatRecipient, 'gift_chat_recipient');
}

export function giftChatRecipients(chatId: number, user: UserRow): GiftRecipient[] {
  const chat = requireGiftChat(chatId, user);
  if (!giftSalesEnabled(user)) return [];
  const owners: GiftOwner[] = chat.type === 'group'
    ? (db.prepare(`SELECT u.id FROM users u JOIN chat_members m ON m.user_id = u.id
         WHERE m.chat_id = ? AND u.id <> ? AND u.is_bot = 0 AND u.is_banned = 0
         ORDER BY u.first_name COLLATE NOCASE, u.id`).all(chat.id, user.id) as { id: number }[])
      .map(({ id }) => ({ type: 'user', id }))
    : [chat.type === 'channel' ? { type: 'channel', id: chat.id } : privateRecipient(chat, user)];
  return owners.flatMap(owner => {
    const info = ownerInfo(owner);
    if (!info?.manager || !giftSalesEnabled(info.manager) || !canViewOwner(info, user)) return [];
    if (chat.type === 'group' && isChatBanned(chatId, owner.id)) return [];
    const accepts = acceptedGiftKinds(owner, user.id, prefs(profileFor(owner)));
    return accepts.length ? [{ ...info.party, accepts }] : [];
  });
}

export function quoteCatalogOrder(user: UserRow, release: string, version: number, count: number, upgrade: boolean, t: number) {
  const row = releaseRow(release);
  if (!row || row.status !== 'published' || row.published_at === null || row.published_at > t) {
    throw conflict(txt.gifts.saleClosed, 'gift_sale_closed');
  }
  const terms = catalogItem(row, user);
  if (terms.version !== version) throw conflict(txt.gifts.changed, 'gift_price_changed');
  if (upgrade && terms.upgradePrice === null) throw badRequest(txt.gifts.upgradeUnavailable);
  if ((terms.remaining !== null && terms.remaining < count) || (terms.buyerRemaining !== null && terms.buyerRemaining < count)) {
    throw conflict(txt.gifts.soldOut, 'gift_sold_out');
  }
  const extra = upgrade ? terms.upgradePrice! : 0;
  return { terms, total: (terms.price + extra) * count, extra };
}

function chargeCatalogOrder(user: UserRow, quote: ReturnType<typeof quoteCatalogOrder>, count: number, expected: number, immediate: boolean) {
  const { terms, total, extra } = quote;
  if (total !== expected) throw conflict(txt.gifts.changed, 'gift_price_changed');
  const balance = finiteBalance(user);
  if (balance < total) throw new HttpError(400, 'insufficient_funds', txt.bank.insufficient, { balance, shortfall: total - balance });
  accountChange(user, -terms.price * count, 'gift_buy', terms.title);
  if (extra) accountChange(user, -extra * count, immediate ? 'gift_upgrade' : 'gift_prepay', terms.title);
  db.prepare('UPDATE gift_releases SET sold = sold + ? WHERE id = ?').run(count, terms.release);
}

export function giftUpgrader(release: string, attributes: NonNullable<GiftReleaseTerms['traits']>) {
  const next = db.prepare('UPDATE gift_releases SET numbered = numbered + 1 WHERE id = ? RETURNING numbered');
  const update = db.prepare('UPDATE gift_instances SET number = ?, traits = ? WHERE id = ?');
  return (id: string) => {
    const traits = Object.fromEntries(GIFT_TRAIT_KINDS.map(kind => {
      let roll = randomInt(100);
      return [kind, attributes[kind].find(trait => (roll -= trait.weight) < 0)!];
    }));
    const sequence = next.get(release) as { numbered: number };
    update.run(sequence.numbered, JSON.stringify(traits), id);
  };
}

export function catalogGiftFactory(user: UserRow, terms: GiftReleaseTerms & { release: string; version: number }, t: number,
  options: { greeting: string; anonymous: boolean; prepaid: number; upgrade: boolean; grant?: boolean }) {
  const greeting = encryptText(options.greeting);
  const upgrade = options.upgrade && terms.traits ? giftUpgrader(terms.release, terms.traits) : undefined;
  const insert = db.prepare(`INSERT INTO gift_instances(id, release_id, version, buyer_id, sender_id, profile_id, bought_at, prepaid, anonymous, greeting, visible)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  return (profile: ProfileRow) => {
    const gift = randomUUID();
    insert.run(gift, terms.release, terms.version, options.grant ? null : user.id, user.id, profile.id, t, options.prepaid, Number(options.anonymous),
      greeting, Number(prefs(profile).autoShow));
    upgrade?.(gift);
    return gift;
  };
}

function buyGift(user: UserRow, command: Extract<GiftCommand, { action: 'buy' | 'buyChat' }>, t: number, after: Effect[]) {
  const chat = command.action === 'buyChat' ? requireGiftChat(command.chatId, user) : undefined;
  const recipients = command.action === 'buyChat' ? command.recipients : [command.recipient];
  if (chat) {
    for (const recipient of recipients) assertChatRecipient(chat, user, recipient);
    assertSlowMode(chat, user);
  }
  const immediate = command.action === 'buyChat' && command.upgrade;
  const withUpgrade = command.action === 'buyChat' ? command.upgrade : command.prepay;
  const quote = quoteCatalogOrder(user, command.release, command.version, recipients.length, withUpgrade, t);
  const { terms, extra } = quote;
  const targets = recipients.map(recipient => receives(recipient, user, immediate ? 'collectible' : terms.supply === null ? 'ordinary' : 'limited'));
  chargeCatalogOrder(user, quote, recipients.length, command.total, immediate);
  const create = catalogGiftFactory(user, terms, t, {
    greeting: command.greeting, anonymous: command.anonymous, upgrade: immediate, prepaid: immediate ? 0 : extra,
  });
  const ids: string[] = [];
  const messages: number[] = [];
  let chatId: number | undefined;
  let visible = false;
  for (const to of targets) {
    const profile = profileFor(to.owner, true);
    const gift = create(profile);
    ids.push(gift);
    visible ||= prefs(profile).autoShow;
    const delivery = deliver(gift, user, to, 'buy', command.greeting, after, terms.price + extra,
      chat && chat.type !== 'channel' ? { chat } : undefined);
    chatId = delivery.chatId;
    messages.push(...delivery.messages);
  }
  invalidate(after, [user.id, ...targets.map(to => to.manager.id)], visible, [user.id]);
  return { gift: ids[0], chatId, messages, debited: command.total };
}

function buyListing(user: UserRow, command: Extract<GiftCommand, { action: 'buyLot' }>, after: Effect[]) {
  const lot = db.prepare('SELECT * FROM gift_listings WHERE id = ?').get(command.lot) as ListingRow | undefined;
  if (!lot || lot.revision !== command.revision || lot.price !== command.price) {
    throw conflict(txt.gifts.changed, 'gift_lot_changed');
  }
  const gift = getGift(lot.gift_id)!;
  const from = infoFromProfile(gift.profile_id);
  const seller = from?.manager;
  if (!seller || seller.id !== lot.seller_id || !giftSalesEnabled(seller) || seller.id === user.id || blocked(user.id, seller.id)) {
    throw forbidden(txt.gifts.tradeUnavailable);
  }
  const chat = command.chatId ? requireGiftChat(command.chatId, user) : undefined;
  if (chat) {
    assertChatRecipient(chat, user, command.recipient);
    assertSlowMode(chat, user);
  }
  const to = receives(command.recipient, user, 'collectible');
  if ((from.owner.type === to.owner.type && from.owner.id === to.owner.id) || blocked(seller.id, to.manager.id)) {
    throw forbidden(txt.gifts.tradeUnavailable);
  }
  const fee = Math.floor(lot.price / 20);
  const { title } = giftCard(gift);
  accountChange(user, -lot.price, 'gift_market_buy', title);
  accountChange(seller, lot.price - fee, 'gift_market_sale', title);
  const greeting = command.greeting ?? '';
  moveGift(gift, to.owner, user.id, greeting, command.anonymous);
  const delivery = deliver(gift.id, user, to, 'buyLot', greeting, after, lot.price, chat && chat.type !== 'channel' ? { chat } : undefined);
  after.push(() => notify('bank', seller.id, txt.gifts.sold(title, lot.price - fee)));
  invalidate(after, [user.id, seller.id, to.manager.id], true, [user.id, seller.id]);
  return { gift: gift.id, lot: lot.id, ...delivery, debited: lot.price, fee };
}

export function saveShowcaseSettings(profile: ProfileRow, command:
  { action: 'preferences'; preferences: GiftPreferences } |
  { action: 'collection'; collection: string; name: string } |
  { action: 'removeCollection'; collection: string },
) {
  if (command.action === 'preferences') {
    db.prepare('UPDATE gift_profiles SET preferences = ? WHERE id = ?').run(JSON.stringify(command.preferences), profile.id);
  } else if (command.action === 'removeCollection') {
    db.prepare('DELETE FROM gift_collections WHERE id = ? AND profile_id = ?').run(command.collection, profile.id);
  } else {
    const duplicate = db.prepare(`SELECT 1 FROM gift_collections WHERE (id = ? AND profile_id != ?)
      OR (profile_id = ? AND name = ? COLLATE NOCASE AND id != ?)`).get(
      command.collection, profile.id, profile.id, command.name, command.collection,
    );
    if (duplicate) throw conflict(txt.gifts.collectionExists);
    db.prepare(`INSERT INTO gift_collections(id, profile_id, name) VALUES (?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET name = excluded.name`).run(command.collection, profile.id, command.name);
  }
}

function changeOwnedGift(user: UserRow, command: Exclude<GiftCommand,
  { action: 'buy' | 'buyChat' | 'buyLot' | 'preferences' | 'collection' | 'removeCollection' }>, t: number, after: Effect[]): ReceiptData {
  const { gift, info } = requireOwnedGift(command.gift, user);
  const terms = JSON.parse(gift.terms) as GiftReleaseTerms;
  const receipt: ReceiptData = { gift: gift.id };
  const users = [user.id];
  let isPublic = !!gift.visible;

  switch (command.action) {
    case 'upgrade': {
      if (gift.number !== null || !terms.traits || terms.upgradePrice === null) throw conflict(txt.gifts.upgradeUnavailable);
      const price = gift.prepaid ? 0 : terms.upgradePrice;
      if (price !== command.price) throw conflict(txt.gifts.changed, 'gift_price_changed');
      if (price) accountChange(user, -price, 'gift_upgrade', terms.title);
      giftUpgrader(gift.release_id, terms.traits)(gift.id);
      receipt.debited = price;
      updateDeliveryCards(gift.id, after);
      break;
    }
    case 'exchange': {
      if (gift.number !== null || t >= gift.bought_at + GIFT_EXCHANGE_MS) throw conflict(txt.gifts.exchangeUnavailable);
      receipt.credited = Math.floor(terms.price * 4 / 5);
      accountChange(user, receipt.credited, 'gift_exchange', terms.title);
      db.prepare("UPDATE gift_instances SET destroyed_at = ?, profile_id = NULL, greeting = '', sender_id = NULL WHERE id = ?")
        .run(t, gift.id);
      updateDeliveryCards(gift.id, after);
      break;
    }
    case 'display':
      db.prepare('UPDATE gift_instances SET visible = ?, pinned = ? WHERE id = ?')
        .run(Number(command.visible), Number(command.visible && command.pinned), gift.id);
      isPublic ||= command.visible;
      break;
    case 'collect': {
      if (!db.prepare('SELECT 1 FROM gift_collections WHERE id = ? AND profile_id = ?').get(command.collection, gift.profile_id)) {
        throw notFound(txt.gifts.collectionNotFound);
      }
      if (command.included) db.prepare('INSERT OR IGNORE INTO gift_collection_items(collection_id, gift_id) VALUES (?, ?)')
        .run(command.collection, gift.id);
      else db.prepare('DELETE FROM gift_collection_items WHERE collection_id = ? AND gift_id = ?').run(command.collection, gift.id);
      break;
    }
    case 'transfer': {
      if (gift.number === null || listingFor(gift.id)) throw conflict(txt.gifts.transferUnavailable);
      const to = receives(command.recipient, user, 'collectible');
      if (info.owner.type === to.owner.type && info.owner.id === to.owner.id) throw badRequest(txt.gifts.sameOwner);
      isPublic = moveGift(gift, to.owner, user.id) || isPublic;
      users.push(to.manager.id);
      Object.assign(receipt, deliver(gift.id, user, to, 'transfer', '', after));
      break;
    }
    case 'list': {
      if (gift.number === null) throw conflict(txt.gifts.tradeUnavailable);
      finiteBalance(user);
      const previous = listingFor(gift.id);
      if ((previous?.revision ?? null) !== command.expectedRevision) throw conflict(txt.gifts.changed, 'gift_lot_changed');
      receipt.lot = previous?.id ?? randomUUID();
      const sequence = db.prepare('UPDATE gift_instances SET listing_revision = listing_revision + 1 WHERE id = ? RETURNING listing_revision')
        .get(gift.id) as { listing_revision: number };
      if (previous) db.prepare('UPDATE gift_listings SET price = ?, revision = ?, updated_at = ? WHERE id = ?')
        .run(command.price, sequence.listing_revision, t, previous.id);
      else db.prepare('INSERT INTO gift_listings(id, gift_id, seller_id, price, revision, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(receipt.lot, gift.id, user.id, command.price, sequence.listing_revision, t);
      isPublic = true;
      break;
    }
    case 'unlist': {
      const listing = listingFor(gift.id);
      if (!listing || listing.revision !== command.expectedRevision) throw conflict(txt.gifts.changed, 'gift_lot_changed');
      db.prepare('DELETE FROM gift_listings WHERE id = ?').run(listing.id);
      receipt.lot = listing.id;
      isPublic = true;
      break;
    }
  }
  invalidate(after, users, isPublic, receipt.debited || receipt.credited ? [user.id] : []);
  return receipt;
}

const tradeActions: readonly Action[] = ['buy', 'buyChat', 'buyLot', 'upgrade', 'exchange', 'transfer', 'list'];

export function giftCommand(user: UserRow, command: GiftCommand) {
  const { requestId, action } = command;
  return mutateGift(user, requestId, action, command, (t, after) => {
    if (tradeActions.includes(action) && !giftSalesEnabled(user)) throw forbidden(txt.gifts.salesDisabled, 'gift_sales_disabled');
    switch (command.action) {
      case 'buyChat':
      case 'buy': return buyGift(user, command, t, after);
      case 'buyLot': return buyListing(user, command, after);
      case 'preferences':
      case 'collection':
      case 'removeCollection':
        saveShowcaseSettings(requireManager(command.owner, user), command);
        invalidate(after, [user.id], true);
        return {};
      default: return changeOwnedGift(user, command, t, after);
    }
  });
}


export interface GiftBotOrder {
  id: string;
  user_id: number;
  chat_id: number;
  release_id: string;
  version: number;
  checkout_id: string;
  quantity: number;
  upgrade: number;
  total: number;
  created_at: number;
  summary_id: number | null;
  invoice_id: number | null;
}

export function giftBotCheckoutPaid(order: GiftBotOrder) {
  return !!db.prepare(`SELECT 1 FROM gift_bot_orders o JOIN gift_operations done
    ON done.actor_id = o.user_id AND done.request_id = o.id WHERE o.user_id = ? AND o.checkout_id = ?`)
    .get(order.user_id, order.checkout_id);
}

export function fulfillGiftBotOrder(user: UserRow, bot: UserRow, order: GiftBotOrder, paid: number) {
  if (giftBotCheckoutPaid(order)) throw conflict(txt.gifts.botAlreadyPurchased);
  const effects: Effect[] = [];
  mutateGift(user, order.id, 'botOrder', order.id, (t, after) => {
    const chat = requireGiftChat(order.chat_id, user);
    if (order.user_id !== user.id || !bot.is_bot || chat.type !== 'private' || privateRecipient(chat, user).id !== bot.id) throw forbidden();
    assertNotBlocked(chat, user);
    if (!giftSalesEnabled(user)) throw forbidden(txt.gifts.salesDisabled, 'gift_sales_disabled');
    if (order.created_at + 30 * 60_000 <= t) throw conflict(txt.gifts.botExpired);
    if (order.quantity < 1 || order.quantity > GIFT_MAX_ORDER) throw badRequest(txt.gifts.botQuantity);
    const upgrade = !!order.upgrade;
    const quote = quoteCatalogOrder(user, order.release_id, order.version, order.quantity, upgrade, t);
    const to = receives({ type: 'user', id: user.id }, user, upgrade ? 'collectible' : quote.terms.supply !== null ? 'limited' : 'ordinary');
    if (quote.total !== paid || order.total !== paid) throw conflict(txt.gifts.changed, 'gift_price_changed');
    finiteBalance(user);
    db.prepare('UPDATE gift_releases SET sold = sold + ? WHERE id = ?').run(order.quantity, order.release_id);
    const { terms } = quote;
    const profile = profileFor(to.owner, true);
    const create = catalogGiftFactory(user, terms, t, { greeting: '', anonymous: false, prepaid: 0, upgrade });
    const item = db.prepare('INSERT INTO gift_bot_order_items(order_id, position, gift_id) VALUES (?, ?, ?)');
    const messages: number[] = [];
    for (let i = 0; i < order.quantity; i++) {
      const gift = create(profile);
      item.run(order.id, i, gift);
      if (order.quantity <= 5) {
        messages.push(...deliver(gift, user, to, 'buy', '', after, terms.price + quote.extra, { chat, sender: bot }).messages);
      }
    }

    const summary = insertMessage(chat, bot, {
      text: txt.gifts.botDone(terms.title, order.quantity, upgrade, order.total),
      files: [],
      replyMarkup: JSON.stringify({ rows: [[{ text: txt.gifts.botShow, callbackData: `items:${order.id}:0` }]] }),
    });
    db.prepare('UPDATE gift_bot_orders SET summary_id = ? WHERE id = ?').run(summary.id, order.id);
    after.push(() => publishMessage(chat, bot, summary));
    invalidate(after, [user.id], prefs(profile).autoShow, [user.id]);
    return { chatId: chat.id, messages: [...messages, summary.id], debited: order.total };
  }, effects);
  return () => { for (const effect of effects) effect(); };
}
