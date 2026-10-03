import { GAME_SAVES_MAX, GAME_SAVE_KEY_RE, GAME_SAVE_MAX_BYTES, betterSave } from '@timba/shared';
import { db, now } from './db.js';
import { badRequest } from './errors.js';
import { txt } from './strings.js';

/**
 * Progress of the mini-games per account (see shared/gameSaves.ts). The client sends what it has,
 * the server keeps the better of each pair and answers with everything: one request syncs a device.
 * The table lives outside the numbered migrations, like the notifications.
 */
export function initGameSaves() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS game_saves (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      key TEXT NOT NULL,
      value TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, key)
    );
  `);
}

interface SaveRow {
  key: string;
  value: string;
}

const parse = (s: string): unknown => {
  try {
    return JSON.parse(s);
  } catch {
    return undefined;
  }
};

export function syncSaves(userId: number, incoming: Record<string, unknown>): Record<string, unknown> {
  const entries = Object.entries(incoming);
  if (entries.length > GAME_SAVES_MAX) throw badRequest(txt.gameSaves.tooMany);
  for (const [key, value] of entries) {
    if (!GAME_SAVE_KEY_RE.test(key) || value === undefined) throw badRequest(txt.gameSaves.badKey);
    if (JSON.stringify(value).length > GAME_SAVE_MAX_BYTES) throw badRequest(txt.gameSaves.tooBig);
  }
  const get = db.prepare('SELECT value FROM game_saves WHERE user_id = ? AND key = ?');
  const put = db.prepare(
    `INSERT INTO game_saves (user_id, key, value, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
  );
  db.transaction(() => {
    const have = (db.prepare('SELECT COUNT(*) c FROM game_saves WHERE user_id = ?').get(userId) as { c: number }).c;
    let fresh = 0;
    for (const [key, value] of entries) {
      const row = get.get(userId, key) as { value: string } | undefined;
      if (!row) {
        if (have + ++fresh > GAME_SAVES_MAX) throw badRequest(txt.gameSaves.tooMany);
        put.run(userId, key, JSON.stringify(value), now());
      } else if (betterSave(key, parse(row.value), value)) put.run(userId, key, JSON.stringify(value), now());
    }
  })();
  const out: Record<string, unknown> = {};
  for (const r of db.prepare('SELECT key, value FROM game_saves WHERE user_id = ?').all(userId) as SaveRow[]) out[r.key] = parse(r.value);
  return out;
}
