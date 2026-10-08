import { EV, draftSchema } from '@timba/shared';
import type { FastifyInstance } from 'fastify';
import { rateLimit, requireAuth } from '../auth.js';
import { db, now } from '../db.js';
import { toUser } from '../realtime.js';
import { parse } from '../util.js';

/** drafts kept per user; the oldest go first */
const DRAFTS_MAX = 300;
/** an erased draft is remembered this long, so that other devices learn it is gone */
const ERASED_KEEP_MS = 30 * 86400_000;

interface DraftRow {
  key: string;
  text: string;
  updated_at: number;
}

/** Unsent texts, the same on every device of the user (like in Telegram). */
export default async function draftRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireAuth);

  // every draft with the time it changed; an empty text is one that was sent or erased
  app.get('/api/drafts', async (req) => {
    const uid = req.auth.user.id;
    db.prepare("DELETE FROM drafts WHERE user_id = ? AND text = '' AND updated_at < ?").run(uid, now() - ERASED_KEEP_MS);
    const rows = db.prepare('SELECT key, text, updated_at FROM drafts WHERE user_id = ?').all(uid) as DraftRow[];
    return Object.fromEntries(rows.map((r) => [r.key, { text: r.text, at: r.updated_at }]));
  });

  app.put('/api/drafts', async (req) => {
    const uid = req.auth.user.id;
    rateLimit(`draft:${uid}`, 120, 60_000);
    const { key, text } = parse(draftSchema, req.body);
    const at = now();
    const value = text.trim() ? text : '';
    db.transaction(() => {
      db.prepare(
        `INSERT INTO drafts (user_id, key, text, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (user_id, key) DO UPDATE SET text = excluded.text, updated_at = excluded.updated_at`,
      ).run(uid, key, value, at);
      db.prepare(
        `DELETE FROM drafts WHERE user_id = ? AND key IN (
           SELECT key FROM drafts WHERE user_id = ? ORDER BY updated_at DESC LIMIT -1 OFFSET ?)`,
      ).run(uid, uid, DRAFTS_MAX);
    })();
    // the other tabs and devices take it over
    toUser(uid, EV.draft, { key, text: value, at });
    return { at };
  });
}
