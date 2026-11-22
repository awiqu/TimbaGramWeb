import type { CoinReactionsDTO, CoinReactionsEvent, CoinReactionUnavailableReason } from '@timba/shared';
import { EV } from '@timba/shared';
import { balanceOfUser, bankInfo, requireActive, transfer } from '../bank/bank.js';
import { db, now } from '../db.js';
import { badRequest, conflict, forbidden, notFound } from '../errors.js';
import { getMember, isChatBanned, requireView } from '../permissions.js';
import { toChat } from '../realtime.js';
import { type UserRow, getMessageRow, getUserRow, isBlockedBy, userDTO, usersByIds } from '../serialize.js';
import { txt } from '../strings.js';
import { coinReactionSummaries, isCoinReactionPost } from './coinReactionData.js';

function context(messageId: number, user: UserRow) {
  const m = getMessageRow(messageId);
  if (!m || (m.expires_at !== null && m.expires_at <= now()) ||
    db.prepare('SELECT 1 FROM message_hidden WHERE message_id = ? AND user_id = ?').get(messageId, user.id)) {
    throw notFound(txt.errors.messageNotFound);
  }
  const chat = requireView(m.chat_id, user);
  if (!isCoinReactionPost(chat.type, m)) throw notFound(txt.bank.reactionUnavailable);
  const recipient = chat.owner_id ? getUserRow(chat.owner_id) : undefined;
  const recipientBanned = !!recipient && !!(db.prepare('SELECT banned FROM bank_accounts WHERE user_id = ?')
    .get(recipient.id) as { banned: number } | undefined)?.banned;
  let unavailableReason: CoinReactionUnavailableReason | undefined;
  if (!chat.reactions_enabled) unavailableReason = 'reactions_disabled';
  else if (recipient?.id === user.id) unavailableReason = 'own_channel';
  else if (isChatBanned(chat.id, user.id)) unavailableReason = 'unavailable';
  else if (!getMember(chat.id, user.id)) unavailableReason = 'not_member';
  else if (!recipient || recipient.is_bot || recipientBanned ||
    isBlockedBy(user.id, recipient.id) || isBlockedBy(recipient.id, user.id)) unavailableReason = 'unavailable';
  return { m, chat, recipient, unavailableReason };
}

/** Unlike ordinary channel emoji reactions, paid supporters explicitly appear in the leaderboard. */
export function coinReactions(messageId: number, user: UserRow): CoinReactionsDTO {
  const { unavailableReason } = context(messageId, user);
  return reactionDetails(messageId, user, unavailableReason);
}

function reactionDetails(messageId: number, user: UserRow, contextReason: CoinReactionUnavailableReason | undefined): CoinReactionsDTO {
  const summary = coinReactionSummaries([messageId], user.id).get(messageId) ?? { total: 0, contributors: 0, mine: 0 };
  const rows = db.prepare(`SELECT user_id, SUM(amount) amount FROM message_coin_reactions WHERE message_id = ?
    GROUP BY user_id ORDER BY amount DESC, MIN(created_at), user_id LIMIT 20`).all(messageId) as { user_id: number; amount: number }[];
  const users = usersByIds(rows.map(r => r.user_id));
  const info = bankInfo(user);
  const unavailableReason = contextReason ?? (info.banned ? 'bank_banned' : undefined);
  return {
    ...summary, mine: summary.mine ?? 0, canSend: unavailableReason === undefined, balance: info.balance,
    ...(unavailableReason && { unavailableReason }),
    top: rows.filter(r => users.has(r.user_id)).map(r => ({ user: userDTO(users.get(r.user_id)!, { viewerId: user.id }), amount: r.amount })),
  };
}

/** One database transaction covers the bank ledger, balances and reaction receipt. */
export function sendCoinReaction(messageId: number, user: UserRow, amount: number, requestId: string): CoinReactionsDTO {
  const { m, chat, recipient, unavailableReason } = context(messageId, user);
  const changed = db.transaction(() => {
    const receipt = db.prepare('SELECT message_id, amount FROM message_coin_reactions WHERE user_id = ? AND request_id = ?')
      .get(user.id, requestId) as { message_id: number; amount: number } | undefined;
    if (receipt) {
      if (receipt.message_id !== messageId || receipt.amount !== amount) throw conflict(txt.bank.reactionRequestConflict);
      return false;
    }
    if (unavailableReason || !recipient) throw forbidden(txt.bank.reactionUnavailable);
    requireActive(user);
    requireActive(recipient);
    const recipientBalance = balanceOfUser(recipient);
    if (recipientBalance !== -1 && !Number.isSafeInteger(recipientBalance + amount)) throw badRequest(txt.bank.balanceOverflow);
    transfer(user, recipient, amount, txt.bank.reactionOp(m.id), chat.public_username ?? chat.title);
    db.prepare('INSERT INTO message_coin_reactions(message_id, user_id, request_id, amount, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(messageId, user.id, requestId, amount, now());
    return true;
  })();
  const result = reactionDetails(messageId, user, unavailableReason);
  if (changed) {
    const ev: CoinReactionsEvent = {
      chatId: chat.id, messageId, userId: user.id, amount,
      userTotal: result.mine,
      coinReactions: { total: result.total, contributors: result.contributors },
    };
    toChat(chat.id, EV.coinReactions, ev);
  }
  return result;
}
