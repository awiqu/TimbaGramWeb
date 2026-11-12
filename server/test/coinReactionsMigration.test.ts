import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { expect, it } from 'vitest';
import { initDb } from '../src/db.js';

it('adds paid reactions to an existing database without changing users, messages or balances', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'timba-coins-mig-'));
  const file = path.join(dir, 'migration.db');
  try {
    const db = initDb(file);
    const userId = Number(db.prepare("INSERT INTO users(username, password_hash, created_at) VALUES ('old_coins', 'x', 1)").run().lastInsertRowid);
    db.prepare('INSERT INTO bank_accounts(user_id, balance, created_at) VALUES (?, 12345, 1)').run(userId);
    const chatId = Number(db.prepare("INSERT INTO chats(type, created_at, last_activity_at) VALUES ('private', 1, 1)").run().lastInsertRowid);
    const messageId = Number(db.prepare("INSERT INTO messages(chat_id, sender_id, kind, created_at) VALUES (?, ?, 'text', 1)").run(chatId, userId).lastInsertRowid);
    const version = db.pragma('user_version', { simple: true }) as number;
    db.close();
    const old = new Database(file);
    old.exec('DROP TABLE message_coin_reactions'); old.pragma(`user_version = ${version - 1}`); old.close();
    const updated = initDb(file);
    expect(updated.pragma('user_version', { simple: true })).toBe(version);
    expect(updated.prepare('SELECT balance FROM bank_accounts WHERE user_id = ?').get(userId)).toEqual({ balance: 12345 });
    expect(updated.prepare('SELECT COUNT(*) c FROM message_coin_reactions').get()).toEqual({ c: 0 });
    expect(updated.prepare('SELECT sender_id FROM messages WHERE id = ?').get(messageId)).toEqual({ sender_id: userId });
    updated.prepare('INSERT INTO message_coin_reactions(message_id,user_id,request_id,amount,created_at) VALUES (?, ?, ?, 3, 1)')
      .run(messageId, userId, '03cd95ce-9a15-461c-8f12-ce551b5d7c5f');
    updated.close();
    const reopened = initDb(file);
    expect(reopened.prepare('SELECT username FROM users WHERE id = ?').get(userId)).toEqual({ username: 'old_coins' });
    expect(reopened.prepare('SELECT amount FROM message_coin_reactions WHERE user_id = ? AND request_id = ?')
      .get(userId, '03cd95ce-9a15-461c-8f12-ce551b5d7c5f')).toEqual({ amount: 3 });
    reopened.close();
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
