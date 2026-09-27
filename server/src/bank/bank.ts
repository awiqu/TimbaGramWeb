import path from 'node:path';
import type { AdminBankOverview, BankHistory, BankInfo, BankOperation, BankOpKind } from '@timba/shared';
import { ADMIN_USERNAME, BANK_AI_PRICE, BANK_JOKE_PRICE, BANK_START_BALANCE } from '@timba/shared';
import Database from 'better-sqlite3';
import { config } from '../config.js';
import { db } from '../db.js';
import { HttpError, badRequest, forbidden, notFound } from '../errors.js';
import { askGigaChat, gigachatAvailable, type ChatMessage } from '../gigachat.js';
import { type UserRow, displayName, userDTO, usersByIds } from '../serialize.js';
import { txt } from '../strings.js';
import { JOKES } from './jokes.js';

/**
 * PupsoBank — the bank of the PupsoBankVK bot. The tables are exactly the bot's (db/db.py), so
 * PUPSOBANK_DB may point at the bot's pbank.db and both share one ledger. Accounts are keyed by
 * tg_id: VK users have their VK id there, TimbaGram users get the negative TimbaGram id, and the
 * bank's own account is ADMIN_ID of the bot (PUPSOBANK_ADMIN_ID) or, standalone, @admin's account.
 */
let bdb: Database.Database;

export function initBank() {
  const file = config.pupsobankDb || path.join(config.dataDir, 'pupsobank.db');
  bdb = new Database(file === ':memory:' ? ':memory:' : file);
  bdb.pragma('journal_mode = WAL');
  // the VK bot writes to the same file from another process
  bdb.pragma('busy_timeout = 5000');
  bdb.exec(`
    CREATE TABLE IF NOT EXISTS admin_changes (
      id INTEGER PRIMARY KEY AUTOINCREMENT, tg_id INTEGER NOT NULL, change INTEGER NOT NULL, reason TEXT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY (tg_id) REFERENCES users(tg_id));
    CREATE TABLE IF NOT EXISTS game_results (
      id INTEGER PRIMARY KEY AUTOINCREMENT, tg_id INTEGER NOT NULL, game_type TEXT NOT NULL,
      amount_bet INTEGER NOT NULL, result INTEGER NOT NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (tg_id) REFERENCES users(tg_id));
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT, tg_id INTEGER UNIQUE NOT NULL, tcoins INTEGER DEFAULT 0,
      name TEXT, username TEXT, banned INTEGER DEFAULT 0, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT, tg_id INTEGER NOT NULL, amount INTEGER NOT NULL,
      stars_paid INTEGER NOT NULL, payment_id TEXT, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS promo_codes (
      id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT UNIQUE NOT NULL, tcoins INTEGER NOT NULL, max_uses INTEGER,
      used INTEGER DEFAULT 0, active INTEGER DEFAULT 1, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS promo_activations (
      id INTEGER PRIMARY KEY AUTOINCREMENT, tg_id INTEGER NOT NULL, promo_id INTEGER NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY (tg_id) REFERENCES users(tg_id),
      FOREIGN KEY (promo_id) REFERENCES promo_codes(id), UNIQUE(tg_id, promo_id));
    CREATE TABLE IF NOT EXISTS transfers (
      id INTEGER PRIMARY KEY AUTOINCREMENT, from_tg_id INTEGER NOT NULL, to_tg_id INTEGER NOT NULL,
      amount INTEGER NOT NULL, message TEXT, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP);
  `);
}

interface BankUserRow {
  id: number;
  tg_id: number;
  tcoins: number;
  name: string | null;
  username: string | null;
  banned: number;
  created_at: string;
}

const isMessengerAdmin = (u: Pick<UserRow, 'username'>) => u.username.toLowerCase() === ADMIN_USERNAME;

/** The bank account of a TimbaGram user. */
export function accountIdOf(u: UserRow): number {
  if (isMessengerAdmin(u) && config.pupsobankAdminId) return config.pupsobankAdminId;
  return -u.id;
}

/** The TimbaGram user behind a bank account, if any. */
function userIdOfAccount(accountId: number): number | null {
  if (accountId < 0) return -accountId;
  if (config.pupsobankAdminId && accountId === config.pupsobankAdminId) {
    return (db.prepare('SELECT id FROM users WHERE username = ?').get(ADMIN_USERNAME) as { id: number } | undefined)?.id ?? null;
  }
  return null;
}

/** The bank's own account: fees are paid to it, promo codes are paid from it. */
export function bankAccountId(): number {
  if (config.pupsobankAdminId) return config.pupsobankAdminId;
  const admin = db.prepare('SELECT * FROM users WHERE username = ?').get(ADMIN_USERNAME) as UserRow;
  return accountIdOf(admin);
}

const getAccount = (accountId: number) =>
  bdb.prepare('SELECT * FROM users WHERE tg_id = ?').get(accountId) as BankUserRow | undefined;

function ensureBankAccount() {
  bdb.prepare('INSERT OR IGNORE INTO users (tg_id, tcoins, name, username) VALUES (?, 0, ?, ?)').run(
    bankAccountId(),
    txt.bots.bank.firstName,
    ADMIN_USERNAME,
  );
}

/**
 * Open the user's account (with the starting balance) or refresh its name.
 * Returns true when the account was just created.
 */
export function ensureAccount(u: UserRow): boolean {
  const id = accountIdOf(u);
  const res = bdb
    .prepare('INSERT OR IGNORE INTO users (tg_id, tcoins, name, username) VALUES (?, ?, ?, ?)')
    .run(id, BANK_START_BALANCE, displayName(u), u.username);
  if (!res.changes) {
    bdb.prepare('UPDATE users SET name = ?, username = ? WHERE tg_id = ? AND (name IS NOT ? OR username IS NOT ?)').run(
      displayName(u),
      u.username,
      id,
      displayName(u),
      u.username,
    );
  }
  return res.changes > 0;
}

function requireActive(u: UserRow): BankUserRow {
  ensureAccount(u);
  const acc = getAccount(accountIdOf(u))!;
  if (acc.banned) throw forbidden(txt.bank.banned, 'bank_banned');
  return acc;
}

const balanceOf = (accountId: number) => getAccount(accountId)?.tcoins ?? 0;

export function bankInfo(u: UserRow): BankInfo {
  ensureAccount(u);
  const acc = getAccount(accountIdOf(u))!;
  return {
    balance: acc.tcoins,
    accountId: acc.tg_id,
    banned: !!acc.banned,
    jokePrice: BANK_JOKE_PRICE,
    aiPrice: BANK_AI_PRICE,
    aiAvailable: gigachatAvailable(),
  };
}

export function transfer(from: UserRow, to: UserRow, amount: number, message: string): { balance: number } {
  if (from.id === to.id) throw badRequest(txt.bank.selfTransfer);
  requireActive(from);
  ensureAccount(to);
  const fromId = accountIdOf(from);
  const toId = accountIdOf(to);
  if (fromId === toId) throw badRequest(txt.bank.selfTransfer);
  bdb.transaction(() => {
    if (balanceOf(fromId) < amount) throw new HttpError(400, 'insufficient_funds', txt.bank.insufficient);
    bdb.prepare('UPDATE users SET tcoins = tcoins - ? WHERE tg_id = ?').run(amount, fromId);
    bdb.prepare('UPDATE users SET tcoins = tcoins + ? WHERE tg_id = ?').run(amount, toId);
    bdb
      .prepare('INSERT INTO transfers (from_tg_id, to_tg_id, amount, message, created_at) VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)')
      .run(fromId, toId, amount, message);
  })();
  return { balance: balanceOf(fromId) };
}

export const balanceOfUser = (u: UserRow) => balanceOf(accountIdOf(u));

/** Take a fee to the bank, logged like the bot's games; returns a refund function. */
function charge(u: UserRow, game: string, price: number, notEnough: string): () => void {
  requireActive(u);
  ensureBankAccount();
  const id = accountIdOf(u);
  const bank = bankAccountId();
  let rowId = 0;
  bdb.transaction(() => {
    if (balanceOf(id) < price) throw new HttpError(400, 'insufficient_funds', notEnough);
    bdb.prepare('UPDATE users SET tcoins = tcoins - ? WHERE tg_id = ?').run(price, id);
    bdb.prepare('UPDATE users SET tcoins = tcoins + ? WHERE tg_id = ?').run(price, bank);
    rowId = Number(
      bdb.prepare('INSERT INTO game_results (tg_id, game_type, amount_bet, result) VALUES (?, ?, ?, ?)').run(id, game, price, -price)
        .lastInsertRowid,
    );
  })();
  return () =>
    bdb.transaction(() => {
      bdb.prepare('UPDATE users SET tcoins = tcoins + ? WHERE tg_id = ?').run(price, id);
      bdb.prepare('UPDATE users SET tcoins = tcoins - ? WHERE tg_id = ?').run(price, bank);
      bdb.prepare('DELETE FROM game_results WHERE id = ?').run(rowId);
    })();
}

export function buyJoke(u: UserRow) {
  charge(u, 'joke', BANK_JOKE_PRICE, txt.bank.jokeNoMoney);
  const joke = JOKES[Math.floor(Math.random() * JOKES.length)]!;
  return { joke, balance: balanceOfUser(u) };
}

/** УмныйТим from the bot, now paid; the fee comes back if he stays silent. */
export async function askSmartTim(u: UserRow, question: string, history: { role: 'user' | 'assistant'; content: string }[]) {
  if (!gigachatAvailable()) throw new HttpError(503, 'ai_unavailable', txt.bank.aiUnavailable);
  const refund = charge(u, 'ai', BANK_AI_PRICE, txt.bank.aiNoMoney);
  const messages: ChatMessage[] = [{ role: 'system', content: txt.bank.aiPrompt }, ...history.slice(-8), { role: 'user', content: question }];
  try {
    const answer = await askGigaChat(messages, 600);
    return { answer, balance: balanceOfUser(u) };
  } catch {
    refund();
    throw new HttpError(503, 'ai_unavailable', txt.bank.aiUnavailable);
  }
}

export function activatePromo(u: UserRow, rawCode: string): { tcoins: number; balance: number } {
  requireActive(u);
  ensureBankAccount();
  const code = rawCode.trim().toUpperCase();
  const id = accountIdOf(u);
  const bank = bankAccountId();
  let tcoins = 0;
  bdb.transaction(() => {
    const promo = bdb
      .prepare('SELECT id, tcoins, max_uses, used FROM promo_codes WHERE code = ? AND active = 1')
      .get(code) as { id: number; tcoins: number; max_uses: number | null; used: number } | undefined;
    if (!promo) throw badRequest(txt.bank.promoNotFound);
    if (promo.max_uses && promo.used >= promo.max_uses) throw badRequest(txt.bank.promoExhausted);
    if (bdb.prepare('SELECT 1 FROM promo_activations WHERE tg_id = ? AND promo_id = ?').get(id, promo.id)) {
      throw badRequest(txt.bank.promoUsed);
    }
    if (id !== bank && balanceOf(bank) < promo.tcoins) throw badRequest(txt.bank.promoBankEmpty);
    bdb.prepare('UPDATE users SET tcoins = tcoins + ? WHERE tg_id = ?').run(promo.tcoins, id);
    bdb.prepare('UPDATE users SET tcoins = tcoins - ? WHERE tg_id = ?').run(promo.tcoins, bank);
    bdb.prepare('UPDATE promo_codes SET used = used + 1 WHERE id = ?').run(promo.id);
    bdb.prepare('INSERT INTO promo_activations (tg_id, promo_id) VALUES (?, ?)').run(id, promo.id);
    bdb.prepare('INSERT INTO admin_changes (tg_id, change, reason) VALUES (?, ?, ?)').run(id, promo.tcoins, `Активация промокода ${code}`);
    tcoins = promo.tcoins;
  })();
  return { tcoins, balance: balanceOf(id) };
}

/** SQLite CURRENT_TIMESTAMP ("YYYY-MM-DD HH:MM:SS", UTC) to ms. */
const ts = (s: string) => Date.parse(`${s.replace(' ', 'T')}Z`) || 0;

export function history(u: UserRow, offset = 0, limit = 30): BankHistory {
  ensureAccount(u);
  const id = accountIdOf(u);
  const rows = bdb
    .prepare(
      `SELECT * FROM (
         SELECT created_at, CASE WHEN game_type IN ('joke', 'ai') THEN game_type ELSE 'game' END AS kind,
                result AS amount, NULL AS peer, '' AS message
           FROM game_results WHERE tg_id = @id
         UNION ALL
         SELECT t.created_at, CASE WHEN t.from_tg_id = @id THEN 'transfer_out' ELSE 'transfer_in' END,
                CASE WHEN t.from_tg_id = @id THEN -t.amount ELSE t.amount END,
                CASE WHEN t.from_tg_id = @id THEN COALESCE(u_to.username, u_to.name) ELSE COALESCE(u_from.username, u_from.name) END,
                COALESCE(t.message, '')
           FROM transfers t
           LEFT JOIN users u_to ON u_to.tg_id = t.to_tg_id
           LEFT JOIN users u_from ON u_from.tg_id = t.from_tg_id
           WHERE t.from_tg_id = @id OR t.to_tg_id = @id
         UNION ALL
         SELECT created_at, 'payment', amount, NULL, '' FROM payments WHERE tg_id = @id
         UNION ALL
         SELECT pa.created_at, 'promo', pc.tcoins, pc.code, ''
           FROM promo_activations pa JOIN promo_codes pc ON pc.id = pa.promo_id WHERE pa.tg_id = @id
         UNION ALL
         SELECT created_at, 'admin', change, NULL, COALESCE(reason, '') FROM admin_changes
           WHERE tg_id = @id AND COALESCE(reason, '') NOT LIKE 'Активация промокода%'
       ) ORDER BY created_at DESC LIMIT @limit OFFSET @offset`,
    )
    .all({ id, limit: limit + 1, offset }) as {
    created_at: string;
    kind: BankOpKind;
    amount: number;
    peer: string | null;
    message: string;
  }[];
  const items: BankOperation[] = rows.slice(0, limit).map((r) => ({
    kind: r.kind,
    amount: r.amount,
    peer: r.peer,
    message: r.message,
    createdAt: ts(r.created_at),
  }));
  return { items, hasMore: rows.length > limit };
}

/** The account's coins go back to the bank, like /delacc of the bot. */
export function closeAccount(u: UserRow) {
  const id = accountIdOf(u);
  const acc = getAccount(id);
  if (!acc || id === bankAccountId()) return;
  ensureBankAccount();
  bdb.transaction(() => {
    if (acc.tcoins > 0) bdb.prepare('UPDATE users SET tcoins = tcoins + ? WHERE tg_id = ?').run(acc.tcoins, bankAccountId());
    bdb.prepare('DELETE FROM users WHERE tg_id = ?').run(id);
  })();
}

// ---------- admin ----------

export function adminOverview(): AdminBankOverview {
  ensureBankAccount();
  const rows = bdb.prepare('SELECT * FROM users ORDER BY tcoins DESC LIMIT 500').all() as BankUserRow[];
  const userIds = new Map(rows.map((r) => [r.tg_id, userIdOfAccount(r.tg_id)]));
  const users = usersByIds([...userIds.values()].filter((x): x is number => x !== null));
  const promos = bdb.prepare('SELECT * FROM promo_codes ORDER BY created_at DESC').all() as {
    code: string;
    tcoins: number;
    max_uses: number | null;
    used: number;
    active: number;
  }[];
  return {
    bankBalance: balanceOf(bankAccountId()),
    totalBalance: (bdb.prepare('SELECT COALESCE(SUM(tcoins), 0) s FROM users').get() as { s: number }).s,
    accounts: rows.map((r) => {
      const uid = userIds.get(r.tg_id);
      const user = uid ? users.get(uid) : undefined;
      return {
        accountId: r.tg_id,
        user: user ? userDTO(user, { self: true }) : null,
        name: r.name ?? '',
        username: r.username ?? '',
        balance: r.tcoins,
        banned: !!r.banned,
      };
    }),
    promos: promos.map((p) => ({ code: p.code, tcoins: p.tcoins, maxUses: p.max_uses, used: p.used, active: !!p.active })),
    shared: !!config.pupsobankDb,
  };
}

export function adminGive(accountId: number, amount: number, reason: string) {
  if (!getAccount(accountId)) throw notFound(txt.bank.accountNotFound);
  bdb.transaction(() => {
    bdb.prepare('UPDATE users SET tcoins = tcoins + ? WHERE tg_id = ?').run(amount, accountId);
    bdb.prepare('INSERT INTO admin_changes (tg_id, change, reason) VALUES (?, ?, ?)').run(accountId, amount, reason || null);
  })();
  return { balance: balanceOf(accountId), userId: userIdOfAccount(accountId) };
}

export function adminSetBanned(accountId: number, banned: boolean) {
  if (!bdb.prepare('UPDATE users SET banned = ? WHERE tg_id = ?').run(banned ? 1 : 0, accountId).changes) {
    throw notFound(txt.bank.accountNotFound);
  }
}

export function adminCreatePromo(code: string, tcoins: number, maxUses: number | null) {
  try {
    bdb.prepare('INSERT INTO promo_codes (code, tcoins, max_uses) VALUES (?, ?, ?)').run(code.toUpperCase(), tcoins, maxUses);
  } catch {
    throw badRequest(txt.bank.promoExists);
  }
}

export function adminDeletePromo(code: string) {
  if (!bdb.prepare('DELETE FROM promo_codes WHERE code = ?').run(code.toUpperCase()).changes) throw notFound(txt.bank.promoNotFound);
}
