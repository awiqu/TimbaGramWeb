import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { giftReleaseSchema } from '@timba/shared';
import { initDb } from '../src/db.js';

it('replaces unused stock gift drafts on clean and upgraded databases without changing bank or chat data', () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'timba-gifts-migration-'));
  const file = path.join(temp, 'db');
  const verify = (db: ReturnType<typeof initDb>) => {
    expect(db.pragma('user_version', { simple: true })).toBeGreaterThanOrEqual(37);
    expect(db.pragma('foreign_key_check')).toEqual([]);
    const releases = db.prepare(`SELECT r.id, r.status, v.terms FROM gift_releases r JOIN gift_release_versions v
      ON v.release_id = r.id AND v.version = r.active_version ORDER BY r.rowid`).all() as { id: string; status: string; terms: string }[];
    const branded = releases;
    expect(branded.map(r => r.id)).toEqual(['timba-crest', 'timba-cup', 'timba-coin', 'timba-cap', 'timba-crystal', 'timba-medal']);
    expect(branded.map(r => JSON.parse(r.terms).title)).toEqual([
      'Золотой логотип', 'Кубок ТГ', 'ТимбаКоин', 'Кепка ТГ', 'Кристалл', 'Медаль ТГ',
    ]);
    const rarity = [
      ['Медь', 'Серебро', 'Золото', 'Аметист'],
      ['Медь', 'Серебро', 'Золото', 'Графит'],
      ['Медь', 'Серебро', 'Золото', 'Аметист'],
      ['Синяя', 'Зелёная', 'Бордовая', 'Белая'],
      ['Аметист', 'Янтарь', 'Аквамарин', 'Изумруд'],
      ['Медь', 'Серебро', 'Золото', 'Аметист'],
    ];
    for (const [index, { id, status, terms }] of branded.entries()) {
      expect(status).toBe('draft');
      const data = giftReleaseSchema.parse(JSON.parse(terms));
      expect(data.image).toBe(`/gifts/${id}-model-1.webp`);
      expect(data.traits?.model.map(model => model.name)).toEqual(rarity[index]);
      for (const [kind, variants] of Object.entries(data.traits!)) {
        expect(variants.map(t => t.weight)).toEqual([60, 25, 10, 5]);
        expect(variants.map(variant => variant.key).sort()).toEqual([1, 2, 3, 4].map(i => `${kind}-${i}`));
        for (const variant of variants) {
          expect(variant.image).toBe(`/gifts/${id}-${variant.key}.webp`);
          expect(fs.existsSync(new URL(`../../client/public${variant.image}`, import.meta.url))).toBe(true);
        }
      }
    }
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


it('keeps the original terms of an owned gift when v36 raises the active upgrade price', () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'timba-gift-terms-'));
  const file = path.join(temp, 'db');
  try {
    const legacy = initDb(file, 35);
    legacy.exec(`
      INSERT INTO users (id, username, password_hash, created_at) VALUES (1, 'existing', 'x', 1);
      INSERT INTO gift_profiles (id, user_id, preferences) VALUES (1, 1, '{}');
      INSERT INTO gift_instances (id, release_id, version, buyer_id, profile_id, bought_at, prepaid, anonymous)
        VALUES ('purchased', 'fox', 1, 1, 1, 1, 25, 0);
      UPDATE gift_releases SET sold = 1 WHERE id = 'fox';
      UPDATE gift_releases SET status = 'published', published_at = 1 WHERE id = 'lantern';
    `);
    legacy.close();
    const migrated = initDb(file);
    try {
      const active = migrated.prepare(`
        SELECT r.active_version, r.sold, json_extract(v.terms, '$.upgradePrice') AS price
        FROM gift_releases r JOIN gift_release_versions v ON r.id = v.release_id AND r.active_version = v.version
        WHERE r.id = 'fox'
      `).get();
      const owned = migrated.prepare(`
        SELECT i.version, i.prepaid, json_extract(v.terms, '$.upgradePrice') AS price
        FROM gift_instances i JOIN gift_release_versions v ON i.release_id = v.release_id AND i.version = v.version
        WHERE i.id = 'purchased'
      `).get();
      expect(migrated.prepare("SELECT status FROM gift_releases WHERE id = 'lantern'").get()).toEqual({ status: 'published' });
      expect(active).toEqual({ active_version: 2, sold: 1, price: 81 });
      expect(owned).toEqual({ version: 1, prepaid: 25, price: 25 });
      expect(migrated.pragma('foreign_key_check')).toEqual([]);
    } finally {
      migrated.close();
    }
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});
