import type { BotKind } from '@timba/shared';
import { db, now } from './db.js';
import type { UserRow } from './serialize.js';
import { getSettings } from './settings.js';
import { txt } from './strings.js';

/**
 * Built-in accounts. They live in the users table like everybody else (so chats, messages and
 * notifications just work) but nobody can sign in to them: the password hash is not a valid hash.
 */
const BOTS: Record<BotKind, { username: string; firstName: string; lastName: (app: string) => string; bio: (app: string) => string }> = {
  support: { username: 'support', ...txt.bots.support },
  bank: { username: 'pupsobank', ...txt.bots.bank },
};

const cache = new Map<BotKind, number>();

/** Names follow the messenger name from the admin panel ("Поддержка <name>"). */
export function seedBots() {
  cache.clear();
  const app = getSettings().appName;
  for (const [kind, b] of Object.entries(BOTS) as [BotKind, (typeof BOTS)[BotKind]][]) {
    const existing = db.prepare('SELECT id FROM users WHERE bot = ?').get(kind) as { id: number } | undefined;
    if (existing) {
      db.prepare('UPDATE users SET first_name = ?, last_name = ?, bio = ? WHERE id = ?').run(b.firstName, b.lastName(app), b.bio(app), existing.id);
      continue;
    }
    // a person may already use the name: then the bot takes name_bot, name_bot2…
    let username = b.username;
    for (let i = 1; db.prepare('SELECT 1 FROM users WHERE username = ?').get(username); i++) {
      username = `${b.username}_bot${i > 1 ? i : ''}`;
    }
    db.prepare(
      `INSERT INTO users (username, first_name, last_name, bio, password_hash, created_at, bot) VALUES (?, ?, ?, ?, '!', ?, ?)`,
    ).run(username, b.firstName, b.lastName(app), b.bio(app), now(), kind);
  }
}

export function botUser(kind: BotKind): UserRow {
  let id = cache.get(kind);
  let row = id ? (db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined) : undefined;
  if (!row) {
    row = db.prepare('SELECT * FROM users WHERE bot = ?').get(kind) as UserRow | undefined;
    if (!row) {
      seedBots();
      row = db.prepare('SELECT * FROM users WHERE bot = ?').get(kind) as UserRow;
    }
    cache.set(kind, row.id);
  }
  return row;
}

/** The bot on the other side of a private chat (private_key is "smallerId:biggerId"). */
export function privatePeerBot(privateKey: string | null, viewerId: number): BotKind | null {
  if (!privateKey) return null;
  const [a, b] = privateKey.split(':').map(Number);
  const peer = a === viewerId ? b : a;
  if (!peer || peer === viewerId) return null;
  const r = db.prepare('SELECT bot FROM users WHERE id = ?').get(peer) as { bot: BotKind | null } | undefined;
  return r?.bot ?? null;
}
