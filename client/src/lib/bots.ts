import type { BotCallbackAnswer, BotCommandDTO, BotInfoDTO, ChatDTO, InlineButtonDTO, MessageDTO } from '@timba/shared';
import { BOT_CALLBACK_WAIT_MS, EV } from '@timba/shared';
import { useEffect } from 'react';
import type { Socket } from 'socket.io-client';
import { t } from '../strings';
import { toast, toastError, useStore } from '../store';
import { ApiError, get, post } from './api';
import { copyText } from './clipboard';

/**
 * Bots in the app: their profile and commands (the «Меню» of a chat), and the buttons under their messages.
 * A press of a callback button goes to the server; the bot answers (or not) and the answer arrives as an event.
 */

const set = useStore.setState;

export const isBot = (u: { isBot?: boolean } | null | undefined) => !!u?.isBot;

// ---------- profiles and commands ----------

const loading = new Set<number>();

export async function loadBotInfo(userId: number, force = false) {
  if ((!force && useStore.getState().botInfo[userId]) || loading.has(userId)) return;
  loading.add(userId);
  try {
    const info = await get<BotInfoDTO>(`/api/bots/${userId}`);
    set((s) => ({ botInfo: { ...s.botInfo, [userId]: info } }));
  } catch {
    /* not a bot any more (deleted): nothing to show */
  } finally {
    loading.delete(userId);
  }
}

export async function loadChatBots(chatId: number) {
  try {
    const list = await get<BotInfoDTO[]>(`/api/chats/${chatId}/bots`);
    set((s) => ({
      botInfo: { ...s.botInfo, ...Object.fromEntries(list.map((b) => [b.userId, b])) },
      chatBots: { ...s.chatBots, [chatId]: list.map((b) => b.userId) },
    }));
  } catch {
    /* no access: no bots to offer */
  }
}

/** A bot's profile, loaded when first needed. */
export function useBotInfo(userId: number | null | undefined, isABot: boolean): BotInfoDTO | undefined {
  const info = useStore((s) => (userId ? s.botInfo[userId] : undefined));
  useEffect(() => {
    if (userId && isABot) void loadBotInfo(userId);
  }, [userId, isABot]);
  return info;
}

export interface MenuCommand extends BotCommandDTO {
  /** @username of the bot */
  bot: string;
  botId: number;
}

/** What the «Меню» of the chat offers: the commands of the bot of a private chat, of every bot in a group. */
export function useChatCommands(chat: ChatDTO): { commands: MenuCommand[]; multi: boolean } {
  const peer = chat.type === 'private' ? chat.peer : null;
  const botInfo = useStore((s) => s.botInfo);
  const groupBots = useStore((s) => s.chatBots[chat.id]);
  const users = useStore((s) => s.users);
  const members = useStore((s) => s.membersVersion[chat.id] ?? 0);
  const isBotChat = !!peer?.isBot;
  useEffect(() => {
    if (peer?.isBot) void loadBotInfo(peer.id);
  }, [peer?.id, peer?.isBot]);
  useEffect(() => {
    if (chat.type === 'group' && chat.me.isMember) void loadChatBots(chat.id);
  }, [chat.id, chat.type, chat.me.isMember, members]);
  if (isBotChat && peer) {
    const info = botInfo[peer.id];
    return { commands: (info?.commands ?? []).map((c) => ({ ...c, bot: peer.username, botId: peer.id })), multi: false };
  }
  const ids = groupBots ?? [];
  const commands = ids.flatMap((id) => {
    const name = users[id]?.username ?? '';
    return (botInfo[id]?.commands ?? []).map((c) => ({ ...c, bot: name, botId: id }));
  });
  return { commands, multi: ids.length > 1 };
}

/** The text a command is sent as: «/start», or «/start@bot» in a group, so that it is clear whose it is. */
export const commandText = (c: MenuCommand, inGroup: boolean) => `/${c.command}${inGroup && c.bot ? `@${c.bot}` : ''}`;

// ---------- buttons under messages ----------

const waiters = new Map<string, { key: string; timer: ReturnType<typeof setTimeout> }>();
/**
 * A fast bot (the built-in ones) answers before the reply to the press has even reached the app: the answer comes
 * over the socket first and the id of the press after it. Such answers wait here for their press.
 */
const earlyAnswers = new Map<string, number>();

const pendingKey = (messageId: number, data: string) => `${messageId}|${data}`;
const clearPending = (key: string) =>
  set((s) => {
    if (!s.botPending[key]) return {};
    const next = { ...s.botPending };
    delete next[key];
    return { botPending: next };
  });

export const askOpen = (url: string) => window.dispatchEvent(new CustomEvent('tg-open-link', { detail: url }));

export const useButtonPending = (messageId: number, data: string | undefined) =>
  useStore((s) => (data ? !!s.botPending[pendingKey(messageId, data)] : false));

/** A tap on a button: a link opens (after the usual question), a text is copied, a callback goes to the bot. */
export async function pressButton(msg: MessageDTO, btn: InlineButtonDTO) {
  if (btn.invoiceId) return void set({ payInvoiceId: btn.invoiceId });
  if (btn.url) return askOpen(btn.url);
  if (btn.copyText !== undefined) {
    if (await copyText(btn.copyText)) toast(t.bots.copied);
    return;
  }
  const data = btn.callbackData;
  if (!data || msg.id < 0) return;
  const key = pendingKey(msg.id, data);
  if (useStore.getState().botPending[key]) return;
  set((s) => ({ botPending: { ...s.botPending, [key]: true } }));
  try {
    const { id } = await post<{ id: string }>(`/api/messages/${msg.id}/callback`, { data });
    if (earlyAnswers.delete(id)) return clearPending(key); // already answered
    // the bot may never answer: the button does not spin for ever
    waiters.set(id, { key, timer: setTimeout(() => finish(id), BOT_CALLBACK_WAIT_MS) });
  } catch (e) {
    clearPending(key);
    if (e instanceof ApiError && e.code === 'button_outdated') toast(t.bots.buttonOutdated, 'error');
    else toastError(e);
  }
}

function finish(callbackId: string) {
  const w = waiters.get(callbackId);
  if (!w) return;
  clearTimeout(w.timer);
  waiters.delete(callbackId);
  clearPending(w.key);
}

function onAnswer(a: BotCallbackAnswer) {
  if (waiters.has(a.id)) finish(a.id);
  else {
    const now = Date.now();
    for (const [id, at] of earlyAnswers) if (now - at > 60_000) earlyAnswers.delete(id);
    earlyAnswers.set(a.id, now);
  }
  if (a.alert && a.text) set({ botAlert: a.text });
  else if (a.text) toast(a.text);
  if (a.url) askOpen(a.url);
}

export function bindBotEvents(s: Socket) {
  s.on(EV.botCallbackAnswer, onAnswer);
  s.on(EV.botUpdate, (d: { userId: number }) => {
    const st = useStore.getState();
    // what the app already shows is refreshed: new commands appear in the menu at once
    if (st.botInfo[d.userId]) void loadBotInfo(d.userId, true);
  });
}
