import { randomUUID } from 'node:crypto';
import { GIFT_MAX_ORDER } from '@timba/shared';
import { config } from '../config.js';
import { db, now } from '../db.js';
import { HttpError } from '../errors.js';
import { giftCard, giftQuery, type GiftRow } from '../gifts/data.js';
import { giftCatalog, purchaseGiftBotOrder, quoteCatalogOrder, type GiftBotOrder } from '../gifts/service.js';
import { getUserRow, type UserRow } from '../serialize.js';
import { txt } from '../strings.js';
import { callBotMethod } from './api.js';
import type { BuiltinUpdate } from './builtin.js';
import { resolveChat } from './convert.js';
import type { BotRow } from './store.js';

type Button = { text: string; callback_data: string };
type BotMessage = { message_id: number; from?: { id: number }; chat: { id: number; type: string }; text?: string };
type Callback = { id: string; from: { id: number }; message?: BotMessage; data?: string };
const PAGE = 8;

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
    rows: enabled ? [...rows, ...navigation(page, (page + 1) * PAGE < available.length, n => `catalog:${n}`)] : [],
  };
}

async function prepare(bot: BotRow, user: UserRow, chatId: number, quantity: number) {
  const draft = db.prepare('SELECT release_id, version FROM gift_bot_drafts WHERE user_id = ?').get(user.id) as
    Pick<GiftBotOrder, 'release_id' | 'version'> | undefined;
  if (!draft) return send(bot, user.id, txt.gifts.botChooseFirst);
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > GIFT_MAX_ORDER) return send(bot, user.id, txt.gifts.botQuantity);
  if (!giftCatalog(user).enabled) return send(bot, user.id, txt.gifts.salesDisabled);

  const createdAt = now();
  const regular = quoteCatalogOrder(user, draft.release_id, draft.version, quantity, false, createdAt);
  const upgraded = regular.terms.upgradePrice === null ? undefined
    : quoteCatalogOrder(user, draft.release_id, draft.version, quantity, true, createdAt);
  const rows = db.transaction(() => {
    db.prepare(`DELETE FROM gift_bot_orders WHERE user_id = ? AND created_at <= ?
      AND NOT EXISTS (SELECT 1 FROM gift_operations WHERE actor_id = ? AND request_id = gift_bot_orders.id)`)
      .run(user.id, createdAt - 30 * 60_000, user.id);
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
  return send(bot, user.id, txt.gifts.botReview(regular.terms.title, quantity, regular.total, upgraded?.total), rows);
}

async function showItems(bot: BotRow, order: GiftBotOrder, message: BotMessage, page: number) {
  const count = Math.ceil(order.quantity / PAGE);
  if (page >= count) return;
  const rows = db.prepare(giftQuery + ` JOIN gift_bot_order_items entry ON entry.gift_id = i.id
    WHERE entry.order_id = ? AND entry.position >= ? ORDER BY entry.position LIMIT ?`).all(order.id, page * PAGE, PAGE) as GiftRow[];
  const text = [
    txt.gifts.botItems(page + 1, count),
    ...rows.map((row, index) => {
      const gift = giftCard(row);
      return txt.gifts.botItem(page * PAGE + index + 1, gift.title, gift.number, row.destroyed_at !== null);
    }),
  ].join('\n');
  const buttons = navigation(page, page + 1 < count, next => `items:${order.id}:${next}`);
  if (message.message_id === order.summary_id) await send(bot, order.user_id, text, buttons);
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
  const chatId = resolveChat(bot, user.id).id;
  try {
    if (!query) {
      const text = message.text?.trim() ?? '';
      if (/^\/(start|buy)(\s|$)/i.test(text)) {
        const menu = catalog(user, 0);
        await send(bot, user.id, menu.text, menu.rows);
      } else if (/^(?:\/quantity\s+)?\d+$/.test(text)) {
        await prepare(bot, user, chatId, Number(text.replace(/^\/quantity\s+/, '')));
      } else await send(bot, user.id, txt.gifts.botHelp);
      return;
    }

    const [action, value, arg] = (query.data ?? '').split(':');
    if (action === 'catalog') {
      const menu = catalog(user, Number(value));
      await api(bot, 'editMessageText', {
        chat_id: user.id, message_id: message.message_id, text: menu.text, reply_markup: { inline_keyboard: menu.rows },
      });
    } else if (action === 'release') {
      const { enabled, items } = giftCatalog(user);
      const item = items.find(entry => entry.release === value);
      if (!enabled) throw new HttpError(403, 'gift_sales_disabled', txt.gifts.salesDisabled);
      if (!item || item.remaining === 0 || item.buyerRemaining === 0) throw new HttpError(409, 'gift_sold_out', txt.gifts.soldOut);
      db.prepare(`INSERT INTO gift_bot_drafts(user_id, release_id, version) VALUES (?, ?, ?)
        ON CONFLICT(user_id) DO UPDATE SET release_id = excluded.release_id, version = excluded.version`).run(user.id, item.release, item.version);
      const max = Math.min(item.remaining ?? GIFT_MAX_ORDER, item.buyerRemaining ?? GIFT_MAX_ORDER);
      await send(bot, user.id, txt.gifts.botAskQuantity(item.title, max));
    } else if (action === 'confirm' || action === 'items') {
      const order = db.prepare('SELECT * FROM gift_bot_orders WHERE id = ? AND user_id = ? AND chat_id = ?')
        .get(value, user.id, chatId) as GiftBotOrder | undefined;
      if (!order) throw new HttpError(404, 'not_found', txt.gifts.botExpired);
      if (action === 'confirm') {
        const sender = getUserRow(bot.user_id);
        if (sender) purchaseGiftBotOrder(user, sender, order);
      } else if (order.summary_id !== null) await showItems(bot, order, message, Number(arg));
    }
    await api(bot, 'answerCallbackQuery', { callback_query_id: query.id });
  } catch (error) {
    if (!(error instanceof HttpError)) throw error;
    if (query) await api(bot, 'answerCallbackQuery', { callback_query_id: query.id, text: error.message, show_alert: true });
    else await send(bot, user.id, error.message);
  }
}
