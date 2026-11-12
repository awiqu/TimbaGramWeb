import type { CoinReactionsDTO, CoinReactionsEvent } from '@timba/shared';
import { coinReactionSchema, EV } from '@timba/shared';
import { balanceOfUser, bankInfo, requireActive, transfer } from '../bank/bank.js';
import { db, now } from '../db.js';
import { badRequest, conflict, forbidden, notFound } from '../errors.js';
import { getMember, isChatBanned, requireView } from '../permissions.js';
import { toChat } from '../realtime.js';
import { type UserRow, getMessageRow, getUserRow, isBlockedBy, userDTO, usersByIds } from '../serialize.js';
import { txt } from '../strings.js';
import { parse } from '../util.js';
import { coinReactionSummaries } from './coinReactionData.js';

function context(messageId: number, user: UserRow) {
  const m = getMessageRow(messageId);
  if (!m || (m.expires_at !== null && m.expires_at <= now()) ||
    db.prepare('SELECT 1 FROM message_hidden WHERE message_id = ? AND user_id = ?').get(messageId, user.id)) {
    throw notFound(txt.errors.messageNotFound);
  }
  const chat = requireView(m.chat_id, user);
  const recipientId = chat.type === 'channel' && m.thread_id === null ? chat.owner_id : m.sender_id;
  const recipient = recipientId ? getUserRow(recipientId) : undefined;
  const recipientBanned = !!recipient && !!(db.prepare('SELECT banned FROM bank_accounts WHERE user_id = ?')
    .get(recipient.id) as { banned: number } | undefined)?.banned;
  const canSend = !recipientBanned && m.kind !== 'service' && m.sender_id !== user.id && !!recipient && !recipient.is_bot && recipient.id !== user.id &&
    !!getMember(chat.id, user.id) && !isChatBanned(chat.id, user.id) &&
    (chat.type === 'private' || !!chat.reactions_enabled) &&
    !isBlockedBy(user.id, recipient.id) && !isBlockedBy(recipient.id, user.id);
  return { m, chat, recipient, canSend };
}

/** Unlike ordinary channel emoji reactions, paid supporters explicitly appear in the leaderboard. */
export function coinReactions(messageId: number, user: UserRow): CoinReactionsDTO {
  const { canSend } = context(messageId, user);
  const summary = coinReactionSummaries([messageId], user.id).get(messageId) ?? { total: 0, contributors: 0, mine: 0 };
  const rows = db.prepare(`SELECT user_id, SUM(amount) amount FROM message_coin_reactions WHERE message_id = ?
    GROUP BY user_id ORDER BY amount DESC, MIN(created_at), user_id LIMIT 20`).all(messageId) as { user_id: number; amount: number }[];
  const users = usersByIds(rows.map(r => r.user_id));
  const info = bankInfo(user);
  return {
    ...summary, mine: summary.mine ?? 0, canSend: canSend && !info.banned, balance: info.balance,
    top: rows.filter(r => users.has(r.user_id)).map(r => ({ user: userDTO(users.get(r.user_id)!, { viewerId: user.id }), amount: r.amount })),
  };
}

/** One database transaction covers the bank ledger, balances and reaction receipt. */
export function sendCoinReaction(messageId: number, user: UserRow, amount: number, requestId: string): CoinReactionsDTO {
  parse(coinReactionSchema, { amount, requestId });
  const { m, chat, recipient, canSend } = context(messageId, user);
  const changed = db.transaction(() => {
    const receipt = db.prepare('SELECT message_id, amount FROM message_coin_reactions WHERE user_id = ? AND request_id = ?')
      .get(user.id, requestId) as { message_id: number; amount: number } | undefined;
    if (receipt) {
      if (receipt.message_id !== messageId || receipt.amount !== amount) throw conflict(txt.bank.reactionRequestConflict);
      return false;
    }
    if (!canSend || !recipient) throw forbidden(txt.bank.reactionUnavailable);
    requireActive(user);
    requireActive(recipient);
    const recipientBalance = balanceOfUser(recipient);
    if (recipientBalance !== -1 && !Number.isSafeInteger(recipientBalance + amount)) throw badRequest(txt.bank.balanceOverflow);
    const channelPost = chat.type === 'channel' && m.thread_id === null;
    transfer(user, recipient, amount, txt.bank.reactionOp(m.id), channelPost ? (chat.public_username ?? chat.title) : undefined);
    db.prepare('INSERT INTO message_coin_reactions(message_id, user_id, request_id, amount, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(messageId, user.id, requestId, amount, now());
    return true;
  })();
  if (changed) {
    const ev: CoinReactionsEvent = {
      chatId: chat.id, messageId, userId: user.id, amount,
      userTotal: coinReactionSummaries([messageId], user.id).get(messageId)!.mine!,
      coinReactions: coinReactionSummaries([messageId]).get(messageId)!,
    };
    toChat(chat.id, EV.coinReactions, ev);
  }
  return coinReactions(messageId, user);
}
