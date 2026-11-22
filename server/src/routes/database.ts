import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { rateLimit, requireSuperAdmin, verifyPassword } from '../auth.js';
import { db } from '../db.js';
import { badRequest, conflict, forbidden, HttpError, notFound } from '../errors.js';
import {
  databaseWorkspace, hasPendingDatabase, previousDatabase, removeDatabaseWorkspace, snapshotDatabase, stageDatabaseRestore,
} from '../services/databaseMaintenance.js';
import { txt } from '../strings.js';

const MAX_DATABASE_SIZE = 2 * 1024 ** 3;

async function databaseOwner(req: FastifyRequest) {
  await requireSuperAdmin(req);
  if (req.auth.session.impersonator_id) throw forbidden();
}

export default async function databaseRoutes(app: FastifyInstance, opts: {
  dbFile: string;
  restartDatabase?: () => void;
  restoreFailed?: boolean;
}) {
  const { dbFile, restartDatabase } = opts;
  const prefix = '/api/admin/database';
  const auth = { preHandler: databaseOwner };
  let uploading = false;
  let creatingBackup = false;
  const fileBacked = dbFile !== ':memory:';

  app.get(prefix, auth, async (_req, reply) => {
    reply.header('Cache-Control', 'no-store');
    return {
      restoreSupported: fileBacked && !!restartDatabase,
      restorePending: fileBacked && hasPendingDatabase(dbFile),
      restoreFailed: !!opts.restoreFailed,
      previous: fileBacked && fs.existsSync(previousDatabase(dbFile)),
    };
  });

  app.get<{ Querystring: { previous?: string } }>(prefix + '/backup', { ...auth, compress: false }, async (req, reply) => {
    const previous = req.query.previous === '1';
    if (previous && (!fileBacked || !fs.existsSync(previousDatabase(dbFile)))) throw notFound();
    const date = new Date().toISOString().replace(/[:.]/g, '-');
    let file = previousDatabase(dbFile);
    let directory: string | undefined;
    if (!previous) {
      if (creatingBackup) throw conflict(txt.database.busy);
      creatingBackup = true;
      try {
        directory = databaseWorkspace(dbFile);
        file = path.join(directory, 'backup.db');
        await snapshotDatabase(db, file);
      } catch (error) {
        if (directory) removeDatabaseWorkspace(directory);
        throw error;
      } finally {
        creatingBackup = false;
      }
    }
    const stream = fs.createReadStream(file);
    if (directory) stream.once('close', () => removeDatabaseWorkspace(directory));
    reply.raw.on('close', () => stream.destroy());
    return reply.header('Cache-Control', 'private, no-store')
      .header('Content-Disposition', `attachment; filename="timbagram-${previous ? 'before-restore-' : ''}${date}.db"`)
      .header('Content-Length', fs.statSync(file).size)
      .type('application/vnd.sqlite3').send(stream);
  });

  app.post(prefix + '/restore', { ...auth, bodyLimit: MAX_DATABASE_SIZE + 16 * 1024 }, async (req, reply) => {
    if (!fileBacked || !restartDatabase) throw conflict(txt.database.unavailable);
    if (uploading || hasPendingDatabase(dbFile)) throw conflict(txt.database.busy);
    rateLimit(`database-restore:${req.auth.user.id}`, 6, 15 * 60_000);
    uploading = true;
    let directory: string | undefined;
    try {
      const part = await req.file({ limits: { files: 1, fields: 1, fileSize: MAX_DATABASE_SIZE } });
      if (!part || part.fieldname !== 'database') {
        part?.file.resume();
        throw badRequest(txt.database.invalid);
      }
      const field = part.fields.password;
      const password = field && !Array.isArray(field) && field.type === 'field' && typeof field.value === 'string' ? field.value : '';
      if (!password || password.length > 128 || !await verifyPassword(req.auth.user.password_hash, password)) {
        part.file.resume();
        throw forbidden(txt.database.password);
      }
      directory = databaseWorkspace(dbFile);
      const file = path.join(directory, 'upload.db');
      await pipeline(part.file, fs.createWriteStream(file, { flags: 'wx', mode: 0o600 }));
      if (part.file.truncated) throw new HttpError(413, 'database_too_large', txt.database.tooLarge);
      // Ownership or the session can change during a large upload.
      await databaseOwner(req);
      stageDatabaseRestore(file, dbFile, db);
      reply.code(202).header('Cache-Control', 'no-store').send({ accepted: true });
      setTimeout(restartDatabase, 500).unref();
      return reply;
    } finally {
      if (directory) removeDatabaseWorkspace(directory);
      uploading = false;
    }
  });
}
