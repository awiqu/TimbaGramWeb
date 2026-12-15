import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { createSession } from '../src/auth.js';
import { config } from '../src/config.js';
import { encryptText } from '../src/crypt.js';
import { db, now } from '../src/db.js';
import { applyPendingDatabaseRestore, previousDatabase } from '../src/services/databaseMaintenance.js';

const prefix = '/api/admin/database';
const password = 'database-test-admin';

it('exports committed WAL data and verifies a restore before replacing the live database', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'timba-database-test-'));
  const file = path.join(folder, 'timbagram.db');
  const stale = path.join(folder, 'stale.db');
  const copy = path.join(folder, 'download.db');
  config.dataDir = folder;
  config.adminPassword = password;
  let restartCount = 0;
  const app = await buildApp({ dbFile: file, restartDatabase: () => { restartCount++; } });
  const live = db;
  const liveVersion = live.pragma('user_version', { simple: true });
  const { user_id: owner } = db.prepare('SELECT user_id FROM site_admins WHERE is_owner = 1').get() as { user_id: number };
  const visitor = db.prepare("INSERT INTO users(username,password_hash,created_at) VALUES ('visitor','x',?)").run(now()).lastInsertRowid;
  const cookie = (id: number, impersonator?: number) => ({
    cookie: `tg_session=${createSession(id, 'database test', '127.0.0.1', impersonator)}`,
  });
  const headers = cookie(owner);
  const download = (query = '') => app.inject({ url: prefix + '/backup' + query, headers });
  const upload = (bytes: Buffer, secret = password, session = headers) => {
    const boundary = 'timba-sqlite-test';
    return app.inject({
      method: 'POST', url: prefix + '/restore',
      headers: { ...session, 'content-type': 'multipart/form-data; boundary=' + boundary },
      payload: Buffer.concat([
        Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="password"\r\n\r\n${secret}\r\n--${boundary}\r\nContent-Disposition: form-data; name="database"; filename="copy.db"\r\nContent-Type: application/vnd.sqlite3\r\n\r\n`),
        bytes,
        Buffer.from(`\r\n--${boundary}--\r\n`),
      ]),
    });
  };

  try {
    expect((await app.inject({ url: prefix + '/backup' })).statusCode).toBe(401);
    const visitorHeaders = cookie(Number(visitor));
    expect((await app.inject({ url: prefix + '/backup', headers: visitorHeaders })).statusCode).toBe(403);
    expect((await app.inject({ url: prefix + '/backup', headers: cookie(owner, Number(visitor)) })).statusCode).toBe(403);
    expect((await download('?previous=1')).statusCode).toBe(404);

    live.pragma('wal_checkpoint(TRUNCATE)');
    live.prepare('INSERT INTO drafts(user_id,key,text,updated_at) VALUES (?,?,?,?)')
      .run(owner, 'saved', encryptText('текст в WAL'), now());
    expect(fs.statSync(file + '-wal').size).toBeGreaterThan(0);
    fs.copyFileSync(file, stale);
    const old = new Database(stale);
    try { expect(old.prepare('SELECT 1 FROM drafts').get()).toBeUndefined(); } finally { old.close(); }

    const result = await download();
    expect(result.statusCode).toBe(200);
    expect(result.headers['cache-control']).toBe('private, no-store');
    expect(result.headers['content-disposition']).toMatch(/attachment; filename="timbagram-.*\.db"/);
    fs.writeFileSync(copy, result.rawPayload);
    const downloaded = new Database(copy, { readonly: true });
    try {
      expect(downloaded.pragma('journal_mode', { simple: true })).toBe('delete');
      expect(downloaded.prepare('SELECT text FROM drafts').get()).toEqual({ text: 'текст в WAL' });
    } finally { downloaded.close(); }

    expect((await upload(result.rawPayload, password, visitorHeaders)).statusCode).toBe(403);
    expect((await upload(result.rawPayload, 'wrong-password')).statusCode).toBe(403);
    expect((await upload(Buffer.from('invalid database'))).statusCode).toBe(400);

    const wrongKey = new Database(copy);
    const encrypted = live.prepare('SELECT text AS encrypted FROM drafts').get() as { encrypted: string };
    try {
      wrongKey.prepare('UPDATE drafts SET text = ?').run('enc1:' + Buffer.alloc(40).toString('base64url'));
    } finally { wrongKey.close(); }
    expect((await upload(fs.readFileSync(copy))).json()).toMatchObject({ error: 'database_message_key' });
    const wrongSchema = new Database(copy);
    try {
      wrongSchema.prepare('UPDATE drafts SET text = ?').run(encrypted.encrypted);
      wrongSchema.exec('CREATE TABLE extra(id INTEGER)');
    } finally { wrongSchema.close(); }
    expect((await upload(fs.readFileSync(copy))).json()).toMatchObject({ error: 'database_schema' });

    fs.writeFileSync(copy, result.rawPayload);
    const legacy = new Database(copy);
    try {
      legacy.exec('DROP TRIGGER article_image_deleted; DROP TRIGGER article_edited; DROP TRIGGER article_deleted; ALTER TABLE chats DROP COLUMN article_limit;');
      legacy.exec('DROP TABLE autopost_logs; DROP TABLE autopost_messages; DROP TABLE autopost_items; DROP TABLE autopost_sources; DROP TABLE autopost_channels');
      legacy.exec('DROP TABLE device_access; ALTER TABLE gift_instances DROP COLUMN removed_by_admin; PRAGMA user_version = 37');
    } finally { legacy.close(); }
    live.prepare("UPDATE drafts SET text = 'more recent'").run();
    const accepted = await upload(fs.readFileSync(copy));
    expect(accepted.statusCode).toBe(202);
    expect((await app.inject({ url: prefix, headers })).json()).toMatchObject({ restorePending: true, previous: false });
    expect(live.prepare('SELECT text FROM drafts').get()).toEqual({ text: 'more recent' });
    await new Promise(resolve => setTimeout(resolve, 550));
    expect(restartCount).toBe(1);
    await app.close();
    live.close();

    expect(await applyPendingDatabaseRestore(file)).toBe(true);
    expect(await applyPendingDatabaseRestore(file)).toBe(false);
    const restored = new Database(file, { readonly: true });
    const prior = new Database(previousDatabase(file), { readonly: true });
    try {
      expect(restored.prepare('SELECT text FROM drafts').get()).toEqual({ text: 'текст в WAL' });
      expect(restored.pragma('user_version', { simple: true })).toBe(liveVersion);
      expect(prior.prepare('SELECT text FROM drafts').get()).toEqual({ text: 'more recent' });
    } finally { restored.close(); prior.close(); }
  } finally {
    await app.close();
    if (live.open) live.close();
    fs.rmSync(folder, { recursive: true, force: true });
  }
});
