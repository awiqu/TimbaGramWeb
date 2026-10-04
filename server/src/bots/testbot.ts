import { POLL_MAX_OPTIONS, POLL_OPTION_MAX, POLL_QUESTION_MAX, TESTBOT_USERNAME } from '@timba/shared';
import { config } from '../config.js';
import { getUserRow } from '../serialize.js';
import { txt } from '../strings.js';
import { callBotMethod } from './api.js';
import type { BuiltinUpdate } from './builtin.js';
import { BotApiError } from './errors.js';
import { getState, setState } from './state.js';
import type { BotRow } from './store.js';

/**
 * @testbot: makes a poll out of a text. The first line is the question, every next line is an option;
 * the poll is sent back to the chat. /settings switches anonymous votes and several answers.
 */

type Json = Record<string, unknown>;

const api = (bot: BotRow, method: string, params: Json) => callBotMethod(bot, method, params, new Map(), config.publicUrl ?? '');

interface Prefs {
  anonymous: boolean;
  multiple: boolean;
}

function prefs(bot: BotRow, userId: number): Prefs {
  const st = getState(bot, userId);
  return { anonymous: st?.data.anonymous !== false, multiple: st?.data.multiple === true };
}

const settingsKeyboard = (p: Prefs) => ({
  inline_keyboard: [
    [{ text: txt.bots.testAnonymous(p.anonymous ? txt.bots.testOn : txt.bots.testOff), callback_data: 'anon' }],
    [{ text: txt.bots.testMultiple(p.multiple ? txt.bots.testOn : txt.bots.testOff), callback_data: 'multi' }],
  ],
});

export async function testbot(bot: BotRow, update: BuiltinUpdate) {
  if (update.message) await onMessage(bot, update.message as Json);
  else if (update.callback_query) await onCallback(bot, update.callback_query as Json);
}

async function onMessage(bot: BotRow, m: Json) {
  const from = m.from as { id: number } | undefined;
  const chat = m.chat as { id: number; type: string };
  if (!from || typeof m.text !== 'string' || !getUserRow(from.id)) return;
  const send = (text: string, extra: Json = {}) =>
    api(bot, 'sendMessage', { chat_id: chat.id, text, ...(chat.type !== 'private' ? { reply_to_message_id: m.message_id } : {}), ...extra });

  // «/start@testbot» and «@testbot вопрос…» work in groups
  const text = m.text.replace(new RegExp(`@${TESTBOT_USERNAME}\\b`, 'gi'), '').trim();
  const cmd = /^\/([A-Za-z0-9_]+)\b/.exec(text)?.[1]?.toLowerCase();
  if (cmd === 'start' || cmd === 'help') return void (await send(txt.bots.testHelp));
  if (cmd === 'settings') return void (await send(txt.bots.testSettingsTitle, { reply_markup: settingsKeyboard(prefs(bot, from.id)) }));
  if (cmd) return void (await send(txt.bots.testHelp));

  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const [question, ...options] = lines;
  if (!question || options.length < 2) return void (await send(txt.bots.testNeedOptions));
  if (options.length > POLL_MAX_OPTIONS) return void (await send(txt.bots.testTooMany(POLL_MAX_OPTIONS)));
  if (question.length > POLL_QUESTION_MAX) return void (await send(txt.bots.testTooLongQuestion(POLL_QUESTION_MAX)));
  if (options.some((o) => o.length > POLL_OPTION_MAX)) return void (await send(txt.bots.testTooLongOption(POLL_OPTION_MAX)));
  if (new Set(options.map((o) => o.toLowerCase())).size !== options.length) return void (await send(txt.bots.testDuplicates));

  const p = prefs(bot, from.id);
  try {
    await api(bot, 'sendPoll', {
      chat_id: chat.id,
      question,
      options,
      is_anonymous: p.anonymous,
      allows_multiple_answers: p.multiple,
      ...(chat.type !== 'private' ? { reply_to_message_id: m.message_id } : {}),
    });
  } catch (e) {
    const why = e instanceof BotApiError ? e.description.replace(/^[A-Za-z ]+: /, '') : String(e);
    await send(txt.bots.testFailed(why));
  }
}

async function onCallback(bot: BotRow, q: Json) {
  const from = q.from as { id: number };
  const message = q.message as { message_id: number; chat: { id: number } } | undefined;
  if (!message) return;
  const p = prefs(bot, from.id);
  if (q.data === 'anon') p.anonymous = !p.anonymous;
  else if (q.data === 'multi') p.multiple = !p.multiple;
  else return;
  setState(bot, from.id, 'settings', { ...p });
  await api(bot, 'editMessageReplyMarkup', { chat_id: message.chat.id, message_id: message.message_id, reply_markup: settingsKeyboard(p) }).catch(() => {});
  await api(bot, 'answerCallbackQuery', { callback_query_id: q.id, text: txt.bots.testSaved }).catch(() => {});
}
