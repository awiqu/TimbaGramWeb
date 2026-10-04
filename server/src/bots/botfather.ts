import { BOT_ABOUT_MAX, BOT_DESCRIPTION_MAX, BOT_NAME_MAX, USERNAME_RE, ADMIN_USERNAME, isBotUsername } from '@timba/shared';
import { balanceOfUser, bankSettings, ensureAccount } from '../bank/bank.js';
import { config } from '../config.js';
import { HttpError } from '../errors.js';
import { type UserRow, getUserRow } from '../serialize.js';
import { isUsernameTaken } from '../services/chats.js';
import { getFile } from '../services/files.js';
import { txt } from '../strings.js';
import { callBotMethod } from './api.js';
import type { BuiltinUpdate } from './builtin.js';
import { BotApiError } from './errors.js';
import {
  createBot,
  deleteBot,
  parseCommandLines,
  revokeToken,
  setBotAbout,
  setBotAvatar,
  setBotCommands,
  setBotDescription,
  setBotJoinGroups,
  setBotName,
  setBotPrivacy,
} from './manage.js';
import { clearState, getState, setState } from './state.js';
import { botSettings, setWalletMode, transactionsOf, walletInfo, walletOf, withdraw, earnings } from './wallet.js';
import { type BotRow, getBot, ownBots } from './store.js';

/**
 * @BotFather: makes bots and sets them up, the way Telegram's does — by chatting. It is an ordinary bot that
 * happens to run inside the server: it hears updates and answers with Bot API methods.
 */

type Json = Record<string, unknown>;
type Button = { text: string; callback_data?: string; url?: string };

const api = (bot: BotRow, method: string, params: Json) => callBotMethod(bot, method, params, new Map(), config.publicUrl ?? '');

const inline = (rows: Button[][]) => ({ inline_keyboard: rows });
const removeKeyboard = { remove_keyboard: true };
const replyKeyboard = (rows: string[][]) => ({ keyboard: rows.map((r) => r.map((text) => ({ text }))), resize_keyboard: true, one_time_keyboard: true });

const say = (bot: BotRow, chatId: number, text: string, markup?: Json) =>
  api(bot, 'sendMessage', { chat_id: chatId, text, ...(markup ? { reply_markup: markup } : {}) });

const money = (u: UserRow) => {
  ensureAccount(u);
  const b = balanceOfUser(u);
  return b === -1 ? '∞' : b;
};

const dateOf = (ms: number) => new Date(ms).toLocaleDateString(txt.locale);

// ---------- commands ----------

type Pick = 'wallet' | 'setwallet' | 'setname' | 'setdescription' | 'setabouttext' | 'setuserpic' | 'setcommands' | 'deletebot' | 'token' | 'revoke' | 'setjoingroups' | 'setprivacy';
const PICKS = new Set<string>(['wallet', 'setwallet', 'setname', 'setdescription', 'setabouttext', 'setuserpic', 'setcommands', 'deletebot', 'token', 'revoke', 'setjoingroups', 'setprivacy']);

export async function botfather(bot: BotRow, update: BuiltinUpdate) {
  if (update.message) await onMessage(bot, update.message as Json);
  else if (update.callback_query) await onCallback(bot, update.callback_query as Json);
}

async function onMessage(bot: BotRow, m: Json) {
  const from = m.from as { id: number } | undefined;
  const chat = m.chat as { id: number; type: string };
  const user = from ? getUserRow(from.id) : undefined;
  if (!user || chat.type !== 'private') return;
  const text = typeof m.text === 'string' ? m.text.trim() : '';
  const chatId = chat.id;

  const cmd = /^\/([A-Za-z0-9_]+)(?:@\w+)?(?:\s+([\s\S]*))?$/.exec(text);
  const name = cmd?.[1]!.toLowerCase();
  // /empty answers a question, every other command starts over
  if (cmd && name !== 'empty') {
    clearState(bot, user.id);
    return command(bot, user, chatId, name!);
  }

  const st = getState(bot, user.id);
  if (!st) return say(bot, chatId, txt.bots.fatherUnknown);
  const [kind, action] = st.state.split(':') as [string, string];
  switch (kind) {
    case 'newbot':
      return newBotStep(bot, user, chatId, action!, text, st.data);
    case 'pick':
      return pickAnswer(bot, user, chatId, action as Pick, text);
    case 'edit':
      return editAnswer(bot, user, chatId, action!, st.data, m, text, name === 'empty');
    case 'delete':
      return deleteAnswer(bot, user, chatId, st.data, text);
    case 'joingroups':
    case 'privacy':
    case 'walletmode':
      return toggleAnswer(bot, user, chatId, kind, st.data, text);
    default:
      clearState(bot, user.id);
      return say(bot, chatId, txt.bots.fatherUnknown);
  }
}

async function command(bot: BotRow, user: UserRow, chatId: number, name: string) {
  switch (name) {
    case 'start':
    case 'help':
      return say(bot, chatId, txt.bots.fatherHelp(bankSettings().botPrice));
    case 'cancel':
      return say(bot, chatId, txt.bots.fatherCancelled, removeKeyboard);
    case 'newbot':
      return startNewBot(bot, user, chatId);
    case 'mybots':
      return myBots(bot, user, chatId);
    default:
      if (PICKS.has(name)) return pickBot(bot, user, chatId, name as Pick);
      return say(bot, chatId, txt.bots.fatherUnknown);
  }
}

// ---------- /newbot ----------

async function startNewBot(bot: BotRow, user: UserRow, chatId: number) {
  const price = bankSettings().botPrice;
  const settings = botSettings();
  if (!settings.createEnabled) return say(bot, chatId, txt.bots.creationOff);
  if (ownBots(user.id).length >= settings.maxPerUser) return say(bot, chatId, txt.bots.newBotLimit(settings.maxPerUser));
  const balance = money(user);
  if (balance !== '∞' && balance < price) return say(bot, chatId, txt.bots.newBotNoMoney(price, balance));
  setState(bot, user.id, 'newbot:name');
  return say(bot, chatId, txt.bots.newBotStart(price, balance));
}

function confirmKeyboard(price: number) {
  return inline([[{ text: txt.bots.newBotConfirmYes(price), callback_data: 'nb:yes' }, { text: txt.bots.newBotConfirmNo, callback_data: 'nb:no' }]]);
}

async function newBotStep(bot: BotRow, user: UserRow, chatId: number, step: string, text: string, data: Json) {
  if (step === 'name') {
    if (!text || text.length > BOT_NAME_MAX) return say(bot, chatId, txt.bots.newBotNameBad);
    setState(bot, user.id, 'newbot:username', { name: text });
    return say(bot, chatId, txt.bots.newBotAskUsername);
  }
  if (step === 'username') {
    const username = text.replace(/^@/, '');
    if (!USERNAME_RE.test(username)) return say(bot, chatId, txt.bots.newBotUsernameBad);
    if (!isBotUsername(username)) return say(bot, chatId, txt.bots.newBotUsernameNoBot);
    if (username.toLowerCase() === ADMIN_USERNAME || isUsernameTaken(username)) return say(bot, chatId, txt.bots.newBotUsernameTaken);
    setState(bot, user.id, 'newbot:confirm', { name: data.name, username });
    const price = bankSettings().botPrice;
    return say(bot, chatId, txt.bots.newBotConfirm(String(data.name), username, price), confirmKeyboard(price));
  }
  // confirm: the answer is a button; text just brings the question back
  const price = bankSettings().botPrice;
  return say(bot, chatId, txt.bots.newBotConfirm(String(data.name), String(data.username), price), confirmKeyboard(price));
}

async function finishNewBot(bot: BotRow, user: UserRow, chatId: number, messageId: number, data: Json) {
  const name = String(data.name ?? '');
  const username = String(data.username ?? '');
  const price = bankSettings().botPrice;
  try {
    const made = createBot(user, name, username);
    clearState(bot, user.id);
    await api(bot, 'editMessageReplyMarkup', { chat_id: chatId, message_id: messageId });
    const open: Button[][] = config.publicUrl ? [[{ text: txt.bots.newBotDoneButton, url: `${config.publicUrl}/u/${username}` }]] : [];
    return say(bot, chatId, txt.bots.newBotDone(username, made.token), open.length ? inline(open) : undefined);
  } catch (e) {
    const code = e instanceof HttpError ? e.code : '';
    if (code === 'insufficient_funds') {
      clearState(bot, user.id);
      return say(bot, chatId, txt.bots.newBotNoMoney(price, money(user)));
    }
    if (code === 'username_taken') {
      setState(bot, user.id, 'newbot:username', { name });
      return say(bot, chatId, txt.bots.newBotUsernameTaken);
    }
    if (code === 'bot_limit') {
      clearState(bot, user.id);
      return say(bot, chatId, txt.bots.newBotLimit(botSettings().maxPerUser));
    }
    if (code === 'creation_off') {
      clearState(bot, user.id);
      return say(bot, chatId, txt.bots.creationOff);
    }
    clearState(bot, user.id);
    console.error('botfather: newbot', e);
    return say(bot, chatId, txt.bots.newBotFailed);
  }
}

// ---------- choosing a bot ----------

async function myBots(bot: BotRow, user: UserRow, chatId: number) {
  const list = ownBots(user.id);
  if (!list.length) return say(bot, chatId, txt.bots.fatherNoBots);
  return say(bot, chatId, txt.bots.myBotsTitle, inline(listRows(list)));
}

const listRows = (list: { user: UserRow; bot: BotRow }[]): Button[][] =>
  list.map((b) => [{ text: `@${b.user.username}`, callback_data: `b:${b.bot.user_id}` }]);

/** «Choose a bot»: the bots as buttons of a keyboard under the input field, two in a row. */
function pickKeyboard(list: { user: UserRow }[]) {
  const rows: string[][] = [];
  for (let i = 0; i < list.length; i += 2) rows.push(list.slice(i, i + 2).map((b) => `@${b.user.username}`));
  return replyKeyboard(rows);
}

async function pickBot(bot: BotRow, user: UserRow, chatId: number, action: Pick) {
  const list = ownBots(user.id);
  if (!list.length) return say(bot, chatId, txt.bots.fatherNoBots);
  setState(bot, user.id, `pick:${action}`);
  return say(bot, chatId, txt.bots.fatherChooseBot, pickKeyboard(list));
}

async function pickAnswer(bot: BotRow, user: UserRow, chatId: number, action: Pick, text: string) {
  const name = text.replace(/^@/, '').toLowerCase();
  const list = ownBots(user.id);
  const found = list.find((b) => b.user.username.toLowerCase() === name);
  if (!found) return say(bot, chatId, txt.bots.fatherBotNotFound, pickKeyboard(list));
  return afterPick(bot, user, chatId, action, found.bot, found.user);
}

async function afterPick(bot: BotRow, user: UserRow, chatId: number, action: Pick, target: BotRow, targetUser: UserRow) {
  const u = targetUser.username;
  const ask = (state: string, text: string) => {
    setState(bot, user.id, state, { botId: target.user_id });
    return say(bot, chatId, text, removeKeyboard);
  };
  switch (action) {
    case 'setname':
      return ask('edit:name', txt.bots.askNewName(u));
    case 'setdescription':
      return ask('edit:description', txt.bots.askDescription(u));
    case 'setabouttext':
      return ask('edit:about', txt.bots.askAbout(u));
    case 'setuserpic':
      return ask('edit:userpic', txt.bots.askUserpic(u));
    case 'setcommands':
      return ask('edit:commands', txt.bots.askCommands(u));
    case 'deletebot':
      return ask('delete:confirm', txt.bots.askDeleteConfirm(u, bankSettings().botPrice));
    case 'wallet':
      clearState(bot, user.id);
      return say(bot, chatId, walletText(target, targetUser), inline(walletRows(target)));
    case 'setwallet':
      setState(bot, user.id, 'walletmode:choose', { botId: target.user_id });
      return say(bot, chatId, txt.bots.walletAsk(u, walletOf(target)), replyKeyboard([[txt.bots.walletModeBot, txt.bots.walletModeOwner]]));
    case 'token':
      clearState(bot, user.id);
      return say(bot, chatId, txt.bots.tokenShow(u, target.token ?? ''), removeKeyboard);
    case 'revoke':
      clearState(bot, user.id);
      return say(bot, chatId, txt.bots.tokenRevoked(u, revokeToken(target)), removeKeyboard);
    case 'setjoingroups':
      setState(bot, user.id, 'joingroups:choose', { botId: target.user_id });
      return say(bot, chatId, `${txt.bots.joinGroupsWas(u, target.can_join_groups ? txt.bots.joinGroupsOn : txt.bots.joinGroupsOff)}\n\n${txt.bots.joinGroupsAsk(u)}`, replyKeyboard([[txt.bots.joinGroupsAllow, txt.bots.joinGroupsDeny]]));
    case 'setprivacy':
      setState(bot, user.id, 'privacy:choose', { botId: target.user_id });
      return say(bot, chatId, txt.bots.privacyAsk(u, target.privacy_mode ? txt.bots.privacyOn : txt.bots.privacyOff), replyKeyboard([[txt.bots.privacyEnable, txt.bots.privacyDisable]]));
  }
}

/** The bot the person is working on, if it is still theirs. */
function target(user: UserRow, data: Json): { bot: BotRow; user: UserRow } | null {
  const b = getBot(Number(data.botId));
  const u = b ? getUserRow(b.user_id) : undefined;
  return b && u && b.owner_id === user.id ? { bot: b, user: u } : null;
}

// ---------- the answers to "send me the new …" ----------

async function editAnswer(bot: BotRow, user: UserRow, chatId: number, field: string, data: Json, m: Json, text: string, empty: boolean) {
  const t = target(user, data);
  if (!t) {
    clearState(bot, user.id);
    return say(bot, chatId, txt.bots.fatherBotGone, removeKeyboard);
  }
  const done = (msg: string) => {
    clearState(bot, user.id);
    return say(bot, chatId, msg);
  };
  switch (field) {
    case 'name':
      if (!text || text.length > BOT_NAME_MAX) return say(bot, chatId, txt.bots.newBotNameBad);
      setBotName(t.bot, text);
      return done(txt.bots.nameDone);
    case 'description':
      if (empty) {
        setBotDescription(t.bot, '');
        return done(txt.bots.descriptionCleared);
      }
      setBotDescription(t.bot, text.slice(0, BOT_DESCRIPTION_MAX));
      return done(txt.bots.descriptionDone);
    case 'about':
      if (empty) {
        setBotAbout(t.bot, '');
        return done(txt.bots.aboutCleared);
      }
      setBotAbout(t.bot, text.slice(0, BOT_ABOUT_MAX));
      return done(txt.bots.aboutDone);
    case 'userpic': {
      const photo = (m.photo as { file_id: string }[] | undefined)?.[0];
      const file = photo ? getFile(photo.file_id) : undefined;
      if (!file || file.kind !== 'photo') return say(bot, chatId, txt.bots.userpicNeedPhoto);
      setBotAvatar(t.bot, file.id);
      return done(txt.bots.userpicDone);
    }
    case 'commands': {
      if (empty) {
        setBotCommands(t.bot, []);
        return done(txt.bots.commandsCleared);
      }
      const parsed = parseCommandLines(text);
      if ('commands' in parsed) {
        setBotCommands(t.bot, parsed.commands);
        return done(txt.bots.commandsDone(parsed.commands.length));
      }
      const why = {
        format: txt.bots.commandsWhyFormat,
        name: txt.bots.commandsWhyName,
        description: txt.bots.commandsWhyDescription,
        tooMany: txt.bots.commandsWhyTooMany,
        duplicate: txt.bots.commandsWhyDuplicate,
      }[parsed.why];
      return say(bot, chatId, txt.bots.commandsBad(parsed.line, why));
    }
  }
}

async function deleteAnswer(bot: BotRow, user: UserRow, chatId: number, data: Json, text: string) {
  const t = target(user, data);
  clearState(bot, user.id);
  if (!t) return say(bot, chatId, txt.bots.fatherBotGone);
  const norm = text.replace(/[.!\s]+$/, '').toLowerCase();
  if (norm !== txt.bots.deleteConfirmPhrase.toLowerCase() && norm !== 'yes, i am totally sure') return say(bot, chatId, txt.bots.deleteWrongPhrase);
  const username = t.user.username;
  deleteBot(t.bot);
  return say(bot, chatId, txt.bots.deleteDone(username));
}

async function toggleAnswer(bot: BotRow, user: UserRow, chatId: number, kind: string, data: Json, text: string) {
  const t = target(user, data);
  if (!t) {
    clearState(bot, user.id);
    return say(bot, chatId, txt.bots.fatherBotGone, removeKeyboard);
  }
  const x = text.toLowerCase();
  if (kind === 'walletmode') {
    const owner = x === txt.bots.walletModeOwner.toLowerCase();
    if (!owner && x !== txt.bots.walletModeBot.toLowerCase()) return say(bot, chatId, txt.bots.walletAsk(t.user.username, walletOf(t.bot)));
    setWalletMode(t.bot, owner ? 'owner' : 'bot');
    clearState(bot, user.id);
    return say(bot, chatId, owner ? txt.bots.walletOwnerDone : txt.bots.walletBotDone, removeKeyboard);
  }
  if (kind === 'joingroups') {
    if (x === txt.bots.joinGroupsAllow.toLowerCase()) setBotJoinGroups(t.bot, true);
    else if (x === txt.bots.joinGroupsDeny.toLowerCase()) setBotJoinGroups(t.bot, false);
    else return say(bot, chatId, txt.bots.joinGroupsAsk(t.user.username));
    clearState(bot, user.id);
    return say(bot, chatId, x === txt.bots.joinGroupsAllow.toLowerCase() ? txt.bots.joinGroupsAllowedDone : txt.bots.joinGroupsDeniedDone, removeKeyboard);
  }
  if (x === txt.bots.privacyEnable.toLowerCase()) setBotPrivacy(t.bot, true);
  else if (x === txt.bots.privacyDisable.toLowerCase()) setBotPrivacy(t.bot, false);
  else return say(bot, chatId, txt.bots.privacyAsk(t.user.username, t.bot.privacy_mode ? txt.bots.privacyOn : txt.bots.privacyOff));
  clearState(bot, user.id);
  return say(bot, chatId, x === txt.bots.privacyEnable.toLowerCase() ? txt.bots.privacyEnabledDone : txt.bots.privacyDisabledDone, removeKeyboard);
}

// ---------- the buttons of /mybots ----------

const botMenuRows = (id: number): Button[][] => [
  [{ text: txt.bots.btnToken, callback_data: `t:${id}` }, { text: txt.bots.btnWallet, callback_data: `w:${id}` }],
  [{ text: txt.bots.btnEditName, callback_data: `e:${id}:name` }, { text: txt.bots.btnEditDescription, callback_data: `e:${id}:description` }],
  [{ text: txt.bots.btnEditAbout, callback_data: `e:${id}:about` }, { text: txt.bots.btnEditPic, callback_data: `e:${id}:userpic` }],
  [{ text: txt.bots.btnEditCommands, callback_data: `e:${id}:commands` }, { text: txt.bots.btnSettings, callback_data: `s:${id}` }],
  [{ text: txt.bots.btnDelete, callback_data: `d:${id}` }],
  [{ text: txt.bots.btnBackToList, callback_data: 'l' }],
];

// ---------- the till of a bot ----------

const coins = (n: number) => (n === -1 ? '∞' : n);

function walletText(b: BotRow, u: UserRow) {
  const w = walletInfo(b);
  const e = earnings(b.user_id);
  return txt.bots.walletTitle(u.username, w.wallet, coins(w.balance), coins(w.ownBalance), e.paid, e.earned);
}

function walletRows(b: BotRow): Button[][] {
  const w = walletInfo(b);
  const rows: Button[][] = [];
  if (w.ownBalance > 0) rows.push([{ text: txt.bots.btnWalletWithdraw(w.ownBalance), callback_data: `ww:${b.user_id}` }]);
  rows.push([{ text: txt.bots.btnWalletToggle(w.wallet), callback_data: `wm:${b.user_id}` }]);
  rows.push([{ text: txt.bots.btnWalletHistory, callback_data: `wh:${b.user_id}` }]);
  rows.push([{ text: txt.bots.btnBack, callback_data: `b:${b.user_id}` }]);
  return rows;
}

const KIND_TEXT: Record<string, () => string> = {
  payment: () => txt.bots.walletKindPayment,
  refund: () => txt.bots.walletKindRefund,
  payout: () => txt.bots.walletKindPayout,
  withdraw: () => txt.bots.walletKindWithdraw,
  deposit: () => txt.bots.walletKindDeposit,
};

function walletHistory(b: BotRow, u: UserRow) {
  const list = transactionsOf(b, 0, 15);
  if (!list.length) return `${txt.bots.walletHistoryTitle(u.username)}\n\n${txt.bots.walletHistoryEmpty}`;
  const lines = list.map((x) =>
    txt.bots.walletHistoryLine(x.amount >= 0 ? '+' : '−', Math.abs(x.amount), `${(KIND_TEXT[x.type] ?? (() => x.type))()}${x.user ? ` @${x.user.username}` : ''}`),
  );
  return `${txt.bots.walletHistoryTitle(u.username)}\n\n${lines.join('\n')}`;
}

const settingsRows = (t: { bot: BotRow }): Button[][] => [
  [{ text: txt.bots.btnPrivacy(t.bot.privacy_mode ? txt.bots.btnStateOn : txt.bots.btnStateOff), callback_data: `sp:${t.bot.user_id}` }],
  [{ text: txt.bots.btnJoinGroups(t.bot.can_join_groups ? txt.bots.btnStateYes : txt.bots.btnStateNo), callback_data: `sj:${t.bot.user_id}` }],
  [{ text: txt.bots.btnBack, callback_data: `b:${t.bot.user_id}` }],
];

async function onCallback(bot: BotRow, q: Json) {
  const from = q.from as { id: number };
  const user = getUserRow(from.id);
  const message = q.message as { message_id: number; chat: { id: number } } | undefined;
  const data = String(q.data ?? '');
  const answer = (text?: string) => api(bot, 'answerCallbackQuery', { callback_query_id: q.id, ...(text ? { text } : {}) }).catch(() => {});
  if (!user || !message) return;
  const chatId = message.chat.id;
  const messageId = message.message_id;
  const edit = (text: string, rows?: Button[][]) =>
    api(bot, 'editMessageText', { chat_id: chatId, message_id: messageId, text, ...(rows ? { reply_markup: inline(rows) } : {}) }).catch((e) => {
      // pressing the same button twice changes nothing: not an error
      if (!(e instanceof BotApiError && /not modified/.test(e.description))) throw e;
    });

  if (data === 'nb:no') {
    clearState(bot, user.id);
    await edit(txt.bots.newBotCancelled);
    return void answer();
  }
  if (data === 'nb:yes') {
    const st = getState(bot, user.id);
    await answer();
    if (st?.state !== 'newbot:confirm') return void (await edit(txt.bots.newBotCancelled));
    return finishNewBot(bot, user, chatId, messageId, st.data);
  }
  if (data === 'l') {
    const list = ownBots(user.id);
    await edit(list.length ? txt.bots.myBotsTitle : txt.bots.fatherNoBots, list.length ? listRows(list) : undefined);
    return void answer();
  }

  const [op, rawId, field] = data.split(':') as [string, string | undefined, string | undefined];
  const t = rawId ? target(user, { botId: Number(rawId) }) : null;
  if (!t) {
    await edit(txt.bots.fatherBotGone);
    return void answer();
  }
  const u = t.user.username;
  switch (op) {
    case 'b':
      await edit(txt.bots.botMenu(u, t.user.first_name, dateOf(t.bot.created_at)), botMenuRows(t.bot.user_id));
      break;
    case 't':
      await edit(txt.bots.tokenShow(u, t.bot.token ?? ''), [[{ text: txt.bots.btnRevoke, callback_data: `rv:${t.bot.user_id}` }], [{ text: txt.bots.btnBack, callback_data: `b:${t.bot.user_id}` }]]);
      break;
    case 'rv':
      await edit(txt.bots.tokenRevoked(u, revokeToken(t.bot)), [[{ text: txt.bots.btnBack, callback_data: `b:${t.bot.user_id}` }]]);
      break;
    case 'w':
      await edit(walletText(t.bot, t.user), walletRows(t.bot));
      break;
    case 'wm':
      setWalletMode(t.bot, walletOf(t.bot) === 'owner' ? 'bot' : 'owner');
      await edit(walletText(getBot(t.bot.user_id)!, t.user), walletRows(getBot(t.bot.user_id)!));
      break;
    case 'ww': {
      let sum = 0;
      try {
        sum = withdraw(t.bot, user);
      } catch {
        /* the till is empty */
      }
      await edit(walletText(t.bot, t.user), walletRows(t.bot));
      if (sum) await say(bot, chatId, txt.bots.walletWithdrawn(sum, money(user)));
      break;
    }
    case 'wh':
      await edit(walletHistory(t.bot, t.user), [[{ text: txt.bots.btnBack, callback_data: `w:${t.bot.user_id}` }]]);
      break;
    case 's':
      await edit(txt.bots.settingsTitle(u), settingsRows(t));
      break;
    case 'sp':
      setBotPrivacy(t.bot, !t.bot.privacy_mode);
      await edit(txt.bots.settingsTitle(u), settingsRows({ bot: getBot(t.bot.user_id)! }));
      break;
    case 'sj':
      setBotJoinGroups(t.bot, !t.bot.can_join_groups);
      await edit(txt.bots.settingsTitle(u), settingsRows({ bot: getBot(t.bot.user_id)! }));
      break;
    case 'd':
      await edit(txt.bots.deleteAsk(u, bankSettings().botPrice), [
        [{ text: txt.bots.btnDeleteYes, callback_data: `dy:${t.bot.user_id}` }],
        [{ text: txt.bots.btnDeleteNo, callback_data: `b:${t.bot.user_id}` }],
      ]);
      break;
    case 'dy':
      deleteBot(t.bot);
      await edit(txt.bots.deleteDone(u), [[{ text: txt.bots.btnBackToList, callback_data: 'l' }]]);
      break;
    case 'e': {
      const prompts: Record<string, string> = {
        name: txt.bots.askNewName(u),
        description: txt.bots.askDescription(u),
        about: txt.bots.askAbout(u),
        userpic: txt.bots.askUserpic(u),
        commands: txt.bots.askCommands(u),
      };
      if (field && prompts[field]) {
        setState(bot, user.id, `edit:${field}`, { botId: t.bot.user_id });
        await say(bot, chatId, prompts[field]!);
      }
      break;
    }
  }
  void answer();
}
