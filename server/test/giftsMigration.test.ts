import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { giftReleaseSchema } from '@timba/shared';
import { initDb } from '../src/db.js';

it('seeds six drafts on a clean database and upgrades v34 without changing bank or chat data', () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'timba-gifts-migration-'));
  const file = path.join(temp, 'db');
  const verify = (db: ReturnType<typeof initDb>) => {
    expect(db.pragma('user_version', { simple: true })).toBeGreaterThanOrEqual(35);
    expect(db.pragma('foreign_key_check')).toEqual([]);
    const releases = db.prepare(`SELECT r.status, v.terms FROM gift_releases r JOIN gift_release_versions v
      ON v.release_id = r.id AND v.version = r.active_version ORDER BY r.rowid`).all() as { status: string; terms: string }[];
    expect(releases.map(({ status, terms }) => {
      const data = giftReleaseSchema.parse(JSON.parse(terms));
      if (data.traits) for (const set of Object.values(data.traits)) expect(set.map(t => t.weight)).toEqual([70, 25, 5]);
      return [status, data.price, data.supply, data.upgradePrice];
    })).toEqual([
      ['draft', 10, null, null], ['draft', 25, null, null], ['draft', 50, null, null],
      ['draft', 80, 100, 25], ['draft', 150, 50, 50], ['draft', 300, 20, 100],
    ]);
  };
  try {
    const clean = initDb(':memory:');
    verify(clean);
    clean.close();
    const old = initDb(file, 34);
    old.exec(`INSERT INTO users(id, username, password_hash, created_at) VALUES (1, 'existing', 'x', 1);
      INSERT INTO bank_accounts(user_id, balance, created_at) VALUES (1, 71, 1);
      INSERT INTO chats(id, type, created_at, last_activity_at) VALUES (1, 'private', 1, 1);
      INSERT INTO messages(id, chat_id, sender_id, kind, text, created_at) VALUES (1, 1, 1, 'text', 'old text', 1);
      INSERT INTO message_coin_reactions VALUES (1, 1, 'old-request', 1, 1);`);
    old.close();
    const migrated = initDb(file);
    verify(migrated);
    expect(migrated.prepare('SELECT text FROM messages WHERE id = 1').get()).toEqual({ text: 'old text' });
    expect(migrated.prepare('SELECT balance FROM bank_accounts WHERE user_id = 1').get()).toEqual({ balance: 71 });
    expect(migrated.prepare('SELECT amount FROM message_coin_reactions WHERE message_id = 1').get()).toEqual({ amount: 1 });
    migrated.close();
    const reopened = initDb(file);
    verify(reopened);
    reopened.close();
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});
