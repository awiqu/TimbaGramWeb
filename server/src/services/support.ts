import type { BotKind } from '@timba/shared';
import { EV } from '@timba/shared';
import { botUser, privatePeerBot } from '../bots.js';
import { db } from '../db.js';
import { askGigaChat, gigachatAvailable, type ChatMessage } from '../gigachat.js';
import { type ChatRow, getChat } from '../permissions.js';
import { toUser } from '../realtime.js';
import { type MessageRow, type UserRow, displayName, getUserRow } from '../serialize.js';
import { getSettings } from '../settings.js';
import { txt } from '../strings.js';
import { broadcastChat, getOrCreatePrivate } from './chats.js';
import { insertMessage, markRead, publishMessage } from './messages.js';

/** A message from a built-in account to a user, in their private chat. */
export function botSay(kind: BotKind, user: UserRow, text: string): MessageRow {
  const bot = botUser(kind);
  const key = [bot.id, user.id].sort((a, b) => a - b).join(':');
  const existed = !!db.prepare('SELECT 1 FROM chats WHERE private_key = ?').get(key);
  const chat = getOrCreatePrivate(bot, user);
  // a new chat has to reach the user before its first message
  if (!existed) broadcastChat(chat.id);
  const row = insertMessage(chat, bot, { text, files: [] });
  publishMessage(chat, bot, row);
  return row;
}

/** The user's chat with support; a new one starts with a greeting. */
export function openSupport(user: UserRow): ChatRow {
  const bot = botUser('support');
  const chat = getOrCreatePrivate(user, bot);
  if (!db.prepare('SELECT 1 FROM messages WHERE chat_id = ? LIMIT 1').get(chat.id)) {
    publishMessage(chat, bot, insertMessage(chat, bot, { text: txt.support.greeting(getSettings().appName), files: [] }));
  }
  return chat;
}

/** chat id -> a newer message arrived while the answer was being written */
const pending = new Map<number, boolean>();
const inFlight = new Set<Promise<void>>();

/** Called for every message sent to a private chat: support answers its users. */
export function onPrivateMessage(chat: ChatRow, sender: UserRow) {
  if (chat.type !== 'private' || sender.bot) return;
  if (privatePeerBot(chat.private_key, sender.id) !== 'support') return;
  if (pending.has(chat.id)) {
    pending.set(chat.id, true);
    return;
  }
  pending.set(chat.id, false);
  const run = (async () => {
    try {
      do {
        pending.set(chat.id, false);
        await answer(chat.id, sender.id);
      } while (pending.get(chat.id));
    } catch {
      /* the chat or the user is gone */
    } finally {
      pending.delete(chat.id);
    }
  })();
  inFlight.add(run);
  void run.finally(() => inFlight.delete(run));
}

/** Tests: wait for the answers being written. */
export async function supportIdle() {
  while (inFlight.size) await Promise.all([...inFlight]);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function conversation(chatId: number, bot: UserRow, user: UserRow): ChatMessage[] {
  const rows = (
    db
      .prepare(`SELECT * FROM messages WHERE chat_id = ? AND thread_id IS NULL AND kind != 'service' ORDER BY id DESC LIMIT 20`)
      .all(chatId) as MessageRow[]
  ).reverse();
  const out: ChatMessage[] = [{ role: 'system', content: txt.support.prompt(getSettings().appName, displayName(user)) }];
  for (const r of rows) {
    const role = r.sender_id === bot.id ? 'assistant' : 'user';
    const content = r.text.trim() || '[вложение]';
    const last = out[out.length - 1]!;
    // GigaChat wants user and assistant turns to alternate
    if (last.role === role) last.content += `\n${content}`;
    else out.push({ role, content });
  }
  if (out[1]?.role === 'assistant') out.splice(1, 1);
  return out;
}

async function answer(chatId: number, userId: number) {
  const chat = getChat(chatId);
  const user = getUserRow(userId);
  if (!chat || !user) return;
  const bot = botUser('support');
  const last = db.prepare('SELECT MAX(id) id FROM messages WHERE chat_id = ?').get(chatId) as { id: number | null };
  if (last.id) markRead(chatId, bot, last.id);

  let text: string;
  if (gigachatAvailable()) {
    const typing = () => toUser(user.id, EV.typing, { chatId, userId: bot.id });
    typing();
    const timer = setInterval(typing, 4000);
    const started = Date.now();
    try {
      text = await askGigaChat(conversation(chatId, bot, user), 500);
    } catch {
      text = txt.support.fallback;
    } finally {
      clearInterval(timer);
    }
    // a person needs a moment to type
    await sleep(Math.max(0, 1200 - (Date.now() - started)));
  } else {
    // nobody to answer right now: say it once, not after every message
    const lastBot = db
      .prepare('SELECT text FROM messages WHERE chat_id = ? AND sender_id = ? ORDER BY id DESC LIMIT 1')
      .get(chatId, bot.id) as { text: string } | undefined;
    if (lastBot?.text === txt.support.fallback) return;
    text = txt.support.fallback;
  }
  const fresh = getChat(chatId);
  if (!fresh || !getUserRow(userId)) return;
  publishMessage(fresh, bot, insertMessage(fresh, bot, { text, files: [] }));
}
