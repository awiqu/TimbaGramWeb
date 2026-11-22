import { randomUUID } from 'node:crypto';
import { GIFT_MAX_ORDER } from '@timba/shared';
import { config } from '../config.js';
import { db, now } from '../db.js';
import { conflict, HttpError } from '../errors.js';
import { giftCard, giftQuery, type GiftRow } from '../gifts/data.js';
import { fulfillGiftBotOrder, giftBotCheckoutPaid, giftCatalog, quoteCatalogOrder, type GiftBotOrder } from '../gifts/service.js';
import { getUserRow, type UserRow } from '../serialize.js';
import { txt } from '../strings.js';
import { callBotMethod } from './api.js';
import type { BuiltinUpdate } from './builtin.js';
import { resolveChat } from './convert.js';
import type { BotRow } from './store.js';
import { botSettings, cancelInvoice, createInvoice, getInvoice, type InvoiceRow } from './wallet.js';

type Button = { text: string; callback_data: string };
type BotMessage = { message_id: number; from?: { id: number }; chat: { id: number; type: string }; text?: string };
type Callback = { id: string; from: { id: number }; message?: BotMessage; data?: string };
const PAGE = 8;
const ORDER_TTL = 30 * 60_000;
const catalogButton = () => ({ text: txt.gifts.botCatalog, callback_data: 'catalog:0' });
const ordersButton = () => ({ text: txt.gifts.botOrders, callback_data: 'orders:0' });

const api = (bot: BotRow, method: string, params: Record<string, unknown>) =>
  callBotMethod(bot, method, params, new Map(), config.publicUrl ?? '');

function navigation(page: number, more: boolean, data: (page: number) => string): Button[][] {
  const buttons = [];
  if (page > 0) buttons.push({ text: txt.gifts.botPrev, callback_data: data(page - 1) });
  if (more) buttons.push({ text: txt.gifts.botNext, callback_data: data(page + 1) });
  return buttons.length ? [buttons] : [];
}

const send = (bot: BotRow, chatId: number, text: string, rows: Button[][] = []) =>
  api(bot, 'sendMessage', { chat_id: chatId, text, ...(rows.length ? { reply_markup: { inline_keyboard: rows } } : {}) });

function catalog(user: UserRow, page: number) {
  const { enabled, items } = giftCatalog(user);
  const available = items.filter(item => item.remaining !== 0 && item.buyerRemaining !== 0);
  const rows: Button[][] = available.slice(page * PAGE, (page + 1) * PAGE)
    .map(item => [{ text: txt.gifts.botRelease(item.title, item.price), callback_data: `release:${item.release}` }]);
  return {
    text: !enabled ? txt.gifts.salesDisabled : available.length ? txt.gifts.botChoose : txt.gifts.botEmpty,
    rows: [...(enabled ? [...rows, ...navigation(page, (page + 1) * PAGE < available.length, n => `catalog:${n}`)] : []), [ordersButton()]],
  };
}

async function prepare(bot: BotRow, user: UserRow, chatId: number, quantity: number, release?: string) {
  const draft = db.prepare('SELECT release_id, version FROM gift_bot_drafts WHERE user_id = ?').get(user.id) as
    Pick<GiftBotOrder, 'release_id' | 'version'> | undefined;
  if (!draft || (release && release !== draft.release_id)) return send(bot, user.id, txt.gifts.botChooseFirst, [[catalogButton()]]);
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > GIFT_MAX_ORDER) return send(bot, user.id, txt.gifts.botQuantity);
  if (!giftCatalog(user).enabled) return send(bot, user.id, txt.gifts.salesDisabled);

  const createdAt = now();
  const regular = quoteCatalogOrder(user, draft.release_id, draft.version, quantity, false, createdAt);
  const { maxInvoice } = botSettings();
  if (regular.total > maxInvoice) throw conflict(txt.gifts.botInvoiceLimit);
  const upgradePrice = regular.terms.upgradePrice;
  const upgraded = upgradePrice !== null && regular.total + quantity * upgradePrice <= maxInvoice
    ? quoteCatalogOrder(user, draft.release_id, draft.version, quantity, true, createdAt) : undefined;
  const rows = db.transaction(() => {
    db.prepare(`DELETE FROM gift_bot_orders WHERE user_id = ? AND created_at <= ? AND invoice_id IS NULL
      AND NOT EXISTS (SELECT 1 FROM gift_operations WHERE actor_id = ? AND request_id = gift_bot_orders.id)`)
      .run(user.id, createdAt - ORDER_TTL, user.id);
    const insert = db.prepare(`INSERT INTO gift_bot_orders(id, user_id, chat_id, release_id, version, checkout_id, quantity, upgrade, total, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const checkout = randomUUID();
    const order = (total: number, upgrade: boolean): Button[] => {
      const id = randomUUID();
      insert.run(id, user.id, chatId, draft.release_id, draft.version, checkout, quantity, Number(upgrade), total, createdAt);
      return [{ text: upgrade ? txt.gifts.botUpgrade(total) : txt.gifts.botPay(total), callback_data: `confirm:${id}` }];
    };
    return [order(regular.total, false), ...(upgraded ? [order(upgraded.total, true)] : [])];
  })();
  return send(bot, user.id, txt.gifts.botReview(regular.terms.title, quantity, regular.total, upgraded?.total), [...rows, [catalogButton()]]);
}

function issueOrderInvoice(bot: BotRow, user: UserRow, chat: ReturnType<typeof resolveChat>, order: GiftBotOrder) {
  if (!giftCatalog(user).enabled) throw conflict(txt.gifts.salesDisabled);
  const t = now();
  const expiresIn = Math.floor((order.created_at + ORDER_TTL - t) / 1000);
  if (expiresIn < 60) throw conflict(txt.gifts.botExpired);
  if (giftBotCheckoutPaid(order)) throw conflict(txt.gifts.botAlreadyPurchased);
  const previous = db.prepare(`
    SELECT 1 FROM gift_bot_orders o JOIN bot_invoices inv ON inv.id = o.invoice_id
    WHERE o.user_id = ? AND o.checkout_id = ?
      AND inv.status = 'pending' AND inv.expires_at > ?
  `).get(user.id, order.checkout_id, t);
  if (previous) throw conflict(txt.gifts.botInvoiceOpen);
  const quote = quoteCatalogOrder(user, order.release_id, order.version, order.quantity, !!order.upgrade, t);
  if (quote.total !== order.total) throw conflict(txt.gifts.changed, 'gift_price_changed');
  if (quote.total > botSettings().maxInvoice) throw conflict(txt.gifts.botInvoiceLimit);
  const sender = getUserRow(bot.user_id);
  if (!sender) throw conflict(txt.gifts.botExpired);
  const invoice = createInvoice(bot, sender, user, chat, {
    title: quote.terms.title,
    description: txt.gifts.botInvoiceDescription(order.quantity, !!order.upgrade),
    payload: order.id,
    amount: order.total,
    expiresIn,
    extraRows: [[{ text: txt.gifts.botCancelInvoice, callbackData: `cancel:${order.id}` }]],
  });
  db.prepare('UPDATE gift_bot_orders SET invoice_id = ? WHERE id = ?').run(invoice.id, order.id);
}

export function grantGifts(user: UserRow, invoice: InvoiceRow) {
  const order = db.prepare('SELECT * FROM gift_bot_orders WHERE invoice_id = ? AND user_id = ? AND chat_id = ?')
    .get(invoice.id, user.id, invoice.chat_id) as GiftBotOrder | undefined;
  const bot = getUserRow(invoice.bot_id);
  if (!order || !bot || invoice.payload !== order.id) throw conflict(txt.gifts.botExpired);
  return fulfillGiftBotOrder(user, bot, order, invoice.amount);
}

async function showOrders(bot: BotRow, user: UserRow, page: number) {
  const orders = db.prepare(`
    SELECT o.id, o.quantity, json_extract(v.terms, '$.title') AS title
    FROM gift_bot_orders o JOIN gift_release_versions v ON v.release_id = o.release_id AND v.version = o.version
    JOIN gift_operations done ON done.actor_id = o.user_id AND done.request_id = o.id
    WHERE o.user_id = ? ORDER BY o.created_at DESC, o.id LIMIT ? OFFSET ?
  `).all(user.id, PAGE + 1, page * PAGE) as { id: string; quantity: number; title: string }[];
  const rows = orders.slice(0, PAGE).map(order => [{
    text: txt.gifts.botOrderLabel(order.title, order.quantity), callback_data: `open:${order.id}`,
  }]);
  await send(bot, user.id, rows.length ? txt.gifts.botOrders : txt.gifts.botNoOrders,
    [...rows, ...navigation(page, orders.length > PAGE, n => `orders:${n}`), [catalogButton()]]);
}

async function showItems(bot: BotRow, order: GiftBotOrder, message: BotMessage, page: number, open: boolean) {
  const count = Math.ceil(order.quantity / PAGE);
  if (!Number.isSafeInteger(page) || page < 0 || page >= count) return;
  const rows = db.prepare(giftQuery + ` JOIN gift_bot_order_items entry ON entry.gift_id = i.id
    WHERE entry.order_id = ? AND entry.position >= ? ORDER BY entry.position LIMIT ?`).all(order.id, page * PAGE, PAGE) as GiftRow[];
  const text = [
    txt.gifts.botItems(page + 1, count),
    ...rows.map((row, index) => {
      const gift = giftCard(row);
      return txt.gifts.botItem(page * PAGE + index + 1, gift.title, gift.number, row.destroyed_at !== null, !!row.removed_by_admin);
    }),
  ].join('\n');
  const buttons = navigation(page, page + 1 < count, next => `items:${order.id}:${next}`);
  if (open || message.message_id === order.summary_id) await send(bot, order.user_id, text, buttons);
  else await api(bot, 'editMessageText', {
    chat_id: order.user_id, message_id: message.message_id, text, reply_markup: { inline_keyboard: buttons },
  });
}

export async function giftbot(bot: BotRow, update: BuiltinUpdate) {
  const query = update.callback_query as Callback | undefined;
  const message = query?.message ?? update.message as BotMessage | undefined;
  const id = query?.from.id ?? message?.from?.id;
  const user = id === undefined ? undefined : getUserRow(id);
  if (!user || user.is_bot || !message || message.chat.type !== 'private') return;
  if (message.chat.id !== user.id) return;
  const chat = resolveChat(bot, user.id);
  const chatId = chat.id;
  try {
    if (!query) {
      const text = message.text?.trim() ?? '';
      if (!text) return;
      if (/^\/(start|buy)(\s|$)/i.test(text)) {
        const menu = catalog(user, 0);
        await send(bot, user.id, menu.text, menu.rows);
      } else if (/^\/orders(?:\s|$)/i.test(text)) {
        await showOrders(bot, user, 0);
      } else if (/^(?:\/quantity\s+)?\d+$/.test(text)) {
        await prepare(bot, user, chatId, Number(text.replace(/^\/quantity\s+/, '')));
      } else await send(bot, user.id, txt.gifts.botHelp, [[catalogButton(), ordersButton()]]);
      return;
    }

    const [action, value, arg] = (query.data ?? '').split(':');
    if (action === 'catalog') {
      const page = Number(value);
      if (!Number.isSafeInteger(page) || page < 0 || page > 100_000) return;
      const menu = catalog(user, page);
      await api(bot, 'editMessageText', {
        chat_id: user.id, message_id: message.message_id, text: menu.text, reply_markup: { inline_keyboard: menu.rows },
      });
    } else if (action === 'orders') {
      const page = Number(value);
      if (Number.isSafeInteger(page) && page >= 0 && page <= 100_000) await showOrders(bot, user, page);
    } else if (action === 'qty') {
      await prepare(bot, user, chatId, Number(value), arg);
    } else if (action === 'release') {
      const { enabled, items } = giftCatalog(user);
      const item = items.find(entry => entry.release === value);
      if (!enabled) throw new HttpError(403, 'gift_sales_disabled', txt.gifts.salesDisabled);
      if (!item || item.remaining === 0 || item.buyerRemaining === 0) throw new HttpError(409, 'gift_sold_out', txt.gifts.soldOut);
      db.prepare(`INSERT INTO gift_bot_drafts(user_id, release_id, version) VALUES (?, ?, ?)
        ON CONFLICT(user_id) DO UPDATE SET release_id = excluded.release_id, version = excluded.version`).run(user.id, item.release, item.version);
      const max = Math.min(item.remaining ?? GIFT_MAX_ORDER, item.buyerRemaining ?? GIFT_MAX_ORDER,
        Math.floor(botSettings().maxInvoice / item.price));
      if (max < 1) throw conflict(txt.gifts.botInvoiceLimit);
      const quick = [1, 5, 10, 25].filter(quantity => quantity <= max)
        .map(quantity => ({ text: String(quantity), callback_data: `qty:${quantity}:${item.release}` }));
      await send(bot, user.id, txt.gifts.botAskQuantity(item.title, max), [quick, [catalogButton()]]);
    } else if (action === 'confirm' || action === 'items' || action === 'open' || action === 'cancel') {
      const order = db.prepare('SELECT * FROM gift_bot_orders WHERE id = ? AND user_id = ? AND chat_id = ?')
        .get(value, user.id, chatId) as GiftBotOrder | undefined;
      if (!order) throw new HttpError(404, 'not_found', txt.gifts.botExpired);
      if (action === 'confirm') {
        issueOrderInvoice(bot, user, chat, order);
      } else if (action === 'cancel') {
        const invoice = order.invoice_id === null ? undefined : getInvoice(order.invoice_id);
        if (!invoice || invoice.message_id !== message.message_id) throw conflict(txt.gifts.botExpired);
        cancelInvoice(bot, invoice.id);
      } else if (db.prepare('SELECT 1 FROM gift_bot_order_items WHERE order_id = ? LIMIT 1').get(order.id)) await showItems(bot, order, message, action === 'open' ? 0 : Number(arg), action === 'open');
    }
    await api(bot, 'answerCallbackQuery', { callback_query_id: query.id });
  } catch (error) {
    if (!(error instanceof HttpError)) throw error;
    if (query) await api(bot, 'answerCallbackQuery', { callback_query_id: query.id, text: error.message, show_alert: true });
    else await send(bot, user.id, error.message);
  }
}
