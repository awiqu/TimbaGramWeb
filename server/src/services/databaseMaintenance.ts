import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { canDecryptText } from '../crypt.js';
import { migrateDatabaseSchema, type DB } from '../db.js';
import { badRequest } from '../errors.js';
import { txt } from '../strings.js';

const SQLITE_HEADER = Buffer.from('SQLite format 3\0');
const FIRST_SUPPORTED_VERSION = 37;
const version = (database: DB) => database.pragma('user_version', { simple: true }) as number;
const schema = (database: DB) => database.prepare(`SELECT type, name, tbl_name, sql FROM sqlite_schema
  WHERE name NOT GLOB 'sqlite_*' ORDER BY type, name`).all();
const restoreDir = (file: string) => path.join(path.dirname(file), '.database-maintenance');
const pendingFile = (file: string) => path.join(restoreDir(file), 'pending.db');
export const previousDatabase = (file: string) => path.join(restoreDir(file), 'before-restore.db');
export const hasPendingDatabase = (file: string) => fs.existsSync(pendingFile(file));

export function databaseWorkspace(file: string) {
  const directory = restoreDir(file);
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  return fs.mkdtempSync(path.join(directory, 'tmp-'));
}

export function removeDatabaseWorkspace(directory: string) {
  fs.rmSync(directory, { recursive: true, force: true });
}

export async function snapshotDatabase(database: DB, file: string) {
  fs.closeSync(fs.openSync(file, 'wx', 0o600));
  await database.backup(file);
  standaloneDatabase(file);
}

function standaloneDatabase(file: string) {
  const copy = new Database(file, { fileMustExist: true });
  try {
    if (copy.pragma('journal_mode = DELETE', { simple: true }) !== 'delete') {
      throw new Error('Could not checkpoint SQLite database');
    }
  } finally {
    copy.close();
  }
}

function validateDatabase(file: string, live: DB, allowMigration = false) {
  const header = Buffer.alloc(SQLITE_HEADER.length);
  const fd = fs.openSync(file, 'r');
  try {
    fs.readSync(fd, header);
  } finally {
    fs.closeSync(fd);
  }
  if (!header.equals(SQLITE_HEADER)) throw badRequest(txt.database.invalid);
  const candidate = new Database(file, { readonly: !allowMigration, fileMustExist: true });
  try {
    candidate.pragma('trusted_schema = OFF');
    const sourceVersion = version(candidate);
    const expectedVersion = version(live);
    if (sourceVersion < FIRST_SUPPORTED_VERSION || sourceVersion > expectedVersion || (!allowMigration && sourceVersion !== expectedVersion)) {
      throw badRequest(txt.database.version, 'database_version');
    }
    if (candidate.pragma('integrity_check(1)', { simple: true }) !== 'ok') throw badRequest(txt.database.invalid);
    if (sourceVersion < expectedVersion) {
      candidate.pragma('foreign_keys = ON');
      migrateDatabaseSchema(candidate, expectedVersion);
    }
    if (JSON.stringify(schema(candidate)) !== JSON.stringify(schema(live))) throw badRequest(txt.database.schema, 'database_schema');
    // Alias the value to bypass the message text wrapper. These tables may be empty on a new server.
    for (const [table, column] of [
      ['messages', 'text'], ['scheduled_messages', 'text'], ['drafts', 'text'], ['saved_meta', 'note'],
      ['gift_instances', 'greeting'], ['gift_deliveries', 'greeting'],
    ]) {
      const sample = candidate.prepare(`SELECT ${column} AS encrypted FROM ${table}
        WHERE substr(${column}, 1, 5) = 'enc1:' LIMIT 1`).get() as { encrypted: string } | undefined;
      if (sample && !canDecryptText(sample.encrypted)) throw badRequest(txt.database.key, 'database_message_key');
    }
    if (!candidate.prepare('SELECT 1 FROM site_admins a JOIN users u ON u.id = a.user_id WHERE a.is_owner = 1 AND u.is_banned = 0').get()) {
      throw badRequest(txt.database.owner, 'database_owner');
    }
  } finally {
    candidate.close();
  }
}

export function stageDatabaseRestore(upload: string, file: string, live: DB) {
  try {
    validateDatabase(upload, live, true);
    standaloneDatabase(upload);
  } catch (error) {
    if (error instanceof Database.SqliteError) throw badRequest(txt.database.invalid);
    throw error;
  }
  const uploadFd = fs.openSync(upload, 'r');
  try { fs.fsyncSync(uploadFd); } finally { fs.closeSync(uploadFd); }
  fs.renameSync(upload, pendingFile(file));
}

export async function applyPendingDatabaseRestore(file: string) {
  const pending = pendingFile(file);
  if (!fs.existsSync(pending)) return false;
  const temporary = databaseWorkspace(file);
  try {
    const live = new Database(file, { fileMustExist: true });
    try {
      validateDatabase(pending, live);
      // Close and checkpoint the old database before replacing the file, so its WAL can never
      // be replayed into the restored copy.
      const before = path.join(temporary, 'before.db');
      await snapshotDatabase(live, before);
      if (live.pragma('journal_mode = DELETE', { simple: true }) !== 'delete') {
        throw new Error('SQLite is in use by another process');
      }
      fs.renameSync(before, previousDatabase(file));
    } finally {
      live.close();
    }
    fs.renameSync(pending, file);
    return true;
  } finally {
    removeDatabaseWorkspace(temporary);
  }
}

export function discardPendingDatabaseRestore(file: string) {
  fs.rmSync(pendingFile(file), { force: true });
}
