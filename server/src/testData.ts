import { hashPassword } from './auth.js';
import { config } from './config.js';
import { db, now } from './db.js';
import { getUserRow, type UserRow } from './serialize.js';
import type { ChatRow } from './permissions.js';
import { createGroup, getOrCreatePrivate } from './services/chats.js';
import { insertMessage } from './services/messages.js';

/**
 * Тестовые данные для отдельного тестового сервера (TEST_DATA=1).
 *
 * Появляются только в пустой базе, где кроме @admin никого нет: обычный прод и тесты
 * сервера этот файл не затрагивает. Кнопка «Сбросить тестовую базу» в панели стирает
 * каталог data-dev, и при следующем старте данные создаются заново.
 *
 * Пароль всех тестовых аккаунтов — test12345. @admin получает пароль из ADMIN_PASSWORD,
 * как и на проде. Данные намеренно разнообразны: личные чаты, группа с упоминанием и
 * реакцией, публичный канал, непрочитанные сообщения и закреплённые чаты.
 */

export const TEST_PASSWORD = 'test12345';

export const TEST_ACCOUNTS = [
  { username: 'alice', firstName: 'Алиса', lastName: 'Иванова', email: 'alice@example.test', bio: 'Тестовый аккаунт · проверяю чаты' },
  { username: 'bob', firstName: 'Борис', lastName: 'Петров', email: 'bob@example.test', bio: 'Тестовый аккаунт · второй собеседник' },
  { username: 'carol', firstName: 'Карина', lastName: 'Смирнова', email: 'carol@example.test', bio: 'Тестовый аккаунт · проверяю непрочитанные' },
] as const;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

async function createUser(
  account: (typeof TEST_ACCOUNTS)[number],
  passwordHash: string,
  createdAt: number,
): Promise<UserRow> {
  const existing = db.prepare('SELECT * FROM users WHERE username = ?').get(account.username) as UserRow | undefined;
  if (existing) return existing;
  const result = db
    .prepare(
      `INSERT INTO users (username, first_name, last_name, email, email_verified_at, bio, password_hash, created_at, last_seen_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(account.username, account.firstName, account.lastName, account.email, createdAt, account.bio, passwordHash, createdAt, createdAt + 2 * HOUR);
  return getUserRow(Number(result.lastInsertRowid))!;
}

function send(chatId: number, sender: UserRow, text: string, at: number) {
  const chat = db.prepare('SELECT * FROM chats WHERE id = ?').get(chatId) as ChatRow;
  const row = insertMessage(chat, sender, { text, files: [] });
  db.prepare('UPDATE messages SET created_at = ? WHERE id = ?').run(at, row.id);
  db.prepare('UPDATE chats SET last_activity_at = ? WHERE id = ?').run(at, chatId);
  return row;
}

/** Скольким участникам чат ещё не прочитан: last_read_id остаётся на старом сообщении. */
function readUpTo(chatId: number, userId: number, messageId: number) {
  db.prepare('UPDATE chat_members SET last_read_id = ? WHERE chat_id = ? AND user_id = ?').run(messageId, chatId, userId);
}

function pinChat(chatId: number, userId: number) {
  db.prepare('UPDATE chat_members SET pinned_at = ? WHERE chat_id = ? AND user_id = ?').run(now(), chatId, userId);
}

/**
 * Возвращает true, если данные созданы. false — база уже с кем-то, кроме @admin,
 * или это не тестовый сервер.
 */
export async function seedTestData(): Promise<boolean> {
  if (!config.testData) return false;
  // Встроенные боты (@premiumbot, @weatherbot) тоже строки в users: считаем только людей.
  const users = db.prepare('SELECT COUNT(*) AS c FROM users WHERE is_bot = 0 AND bot IS NULL').get() as { c: number };
  if (users.c > 1) return false;

  const admin = db.prepare('SELECT * FROM users WHERE username = ?').get('admin') as UserRow | undefined;
  if (!admin) return false;

  const passwordHash = await hashPassword(TEST_PASSWORD);
  const createdAt = now() - 21 * 24 * HOUR;
  const alice = await createUser(TEST_ACCOUNTS[0], passwordHash, createdAt);
  const bob = await createUser(TEST_ACCOUNTS[1], passwordHash, createdAt + HOUR);
  const carol = await createUser(TEST_ACCOUNTS[2], passwordHash, createdAt + 2 * HOUR);

  const base = Date.now() - 90 * MINUTE;

  // ---------- личный чат @admin ↔ @alice ----------
  const withAlice = getOrCreatePrivate(admin, alice);
  const a1 = send(withAlice.id, admin, 'Привет! Это тестовый сервер TimbaGram 👋', base);
  send(withAlice.id, alice, 'Привет! Данные здесь ненастоящие?', base + 2 * MINUTE);
  send(withAlice.id, alice, 'Если что — я всё сломаю 😄', base + 3 * MINUTE);
  const a4 = send(withAlice.id, admin, 'База отдельная, прод не тронем. Кнопка сброса — в панели деплоя.', base + 4 * MINUTE);
  send(withAlice.id, alice, 'Тогда проверю реакции и ответы.', base + 6 * MINUTE);
  // две последние реплики Алисы остаются непрочитанными у @admin
  readUpTo(withAlice.id, admin.id, a4.id);
  readUpTo(withAlice.id, alice.id, a4.id);
  pinChat(withAlice.id, admin.id);
  db.prepare('INSERT OR IGNORE INTO message_reactions (message_id, user_id, emoji, created_at) VALUES (?, ?, ?, ?)').run(
    a1.id,
    alice.id,
    '❤️',
    base + MINUTE,
  );

  // ---------- личный чат @admin ↔ @bob ----------
  const withBob = getOrCreatePrivate(admin, bob);
  send(withBob.id, bob, 'Проверяю деплой на тесте', base + 10 * MINUTE);
  send(withBob.id, bob, 'Как посмотреть, какая версия сейчас в проде?', base + 11 * MINUTE);
  const b3 = send(withBob.id, admin, 'В панели на карточке «Прод» есть короткий хеш коммита.', base + 12 * MINUTE);
  readUpTo(withBob.id, bob.id, b3.id);
  // у @admin чат с Бобом целиком непрочитан
  readUpTo(withBob.id, admin.id, 0);

  // ---------- личный чат @admin ↔ @carol ----------
  const withCarol = getOrCreatePrivate(admin, carol);
  send(withCarol.id, carol, 'Привет! Тестирую уведомления и поиск.', base + 20 * MINUTE);
  send(withCarol.id, admin, 'Отлично, здесь для этого всё есть.', base + 21 * MINUTE);
  readUpTo(withCarol.id, admin.id, 0);

  // ---------- группа с упоминанием, реакцией и закрепом ----------
  const group = createGroup(
    admin,
    {
      title: 'Тестовая группа',
      description: 'Группа для проверки изменений: сообщения, реакции, упоминания и закрепы.',
      isPublic: false,
      memberIds: [alice.id, bob.id],
    },
    'group',
  );
  const g1 = send(group.id, alice, 'Проверяю группу на тестовом сервере', base + 30 * MINUTE);
  const g2 = send(group.id, bob, 'Ответ из второго аккаунта', base + 31 * MINUTE);
  const g3 = send(group.id, admin, 'Здесь можно проверить упоминание @alice и реакции 👍', base + 32 * MINUTE);
  send(group.id, alice, 'Упоминание пришло, реакция видна 👌', base + 33 * MINUTE);
  db.prepare('INSERT OR IGNORE INTO message_reactions (message_id, user_id, emoji, created_at) VALUES (?, ?, ?, ?)').run(
    g3.id,
    bob.id,
    '👍',
    base + 32 * MINUTE + 30_000,
  );
  readUpTo(group.id, alice.id, g2.id);
  readUpTo(group.id, bob.id, g1.id);
  readUpTo(group.id, admin.id, g1.id);
  pinChat(group.id, admin.id);

  // ---------- публичный канал @timba_test ----------
  const channel = createGroup(
    admin,
    {
      title: 'Тестовый канал',
      description: 'Публичный канал для проверки каналов и комментариев на тесте.',
      isPublic: true,
      publicUsername: 'timba_test',
      memberIds: [alice.id, bob.id],
      signMessages: false,
    },
    'channel',
  );
  const c1 = send(channel.id, admin, 'Первый пост в тестовом канале', base + 40 * MINUTE);
  send(channel.id, admin, 'Второй пост — проверка ленты и счётчика подписчиков', base + 41 * MINUTE);
  readUpTo(channel.id, admin.id, c1.id);
  readUpTo(channel.id, alice.id, c1.id);
  readUpTo(channel.id, bob.id, c1.id);
  pinChat(channel.id, admin.id);

  // ---------- контакты ----------
  const contact = db.prepare('INSERT OR IGNORE INTO user_contacts (user_id, contact_id, created_at) VALUES (?, ?, ?)');
  for (const person of [alice, bob, carol]) {
    contact.run(admin.id, person.id, now());
    contact.run(person.id, admin.id, now());
  }

  // у @admin несколько чатов с новыми сообщениями — как в настоящем мессенджере
  db.prepare('UPDATE users SET last_seen_at = ? WHERE id IN (?, ?, ?)').run(Date.now() - 3 * MINUTE, alice.id, bob.id, carol.id);

  console.log('Тестовые данные созданы: @alice, @bob, @carol / test12345, группа, канал и личные чаты');
  return true;
}
