import { ADMIN_USERNAME, EV, adminSettingsSchema, banUserSchema } from '@timba/shared';
import type { FastifyInstance } from 'fastify';
import { isAdmin, requireAdmin } from '../auth.js';
import { db } from '../db.js';
import { forbidden, notFound } from '../errors.js';
import type { ChatRow } from '../permissions.js';
import { disconnectAllExcept, disconnectUser, onlineCount, toAll, toUser } from '../realtime.js';
import { type UserRow, getUserRow, userDTO, usersByIds } from '../serialize.js';
import { uploadsBytes } from '../services/files.js';
import { appStatus, updateSettings } from '../settings.js';
import { intParam, parse } from '../util.js';
import { txt } from '../strings.js';

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);
const count = (sql: string) => (db.prepare(sql).get() as { c: number }).c;

export default async function adminRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireAdmin);

  app.get('/api/admin/stats', async () => ({
    users: count('SELECT COUNT(*) c FROM users'),
    bannedUsers: count('SELECT COUNT(*) c FROM users WHERE is_banned = 1'),
    groups: count(`SELECT COUNT(*) c FROM chats WHERE type = 'group'`),
    channels: count(`SELECT COUNT(*) c FROM chats WHERE type = 'channel'`),
    privateChats: count(`SELECT COUNT(*) c FROM chats WHERE type = 'private'`),
    messages: count('SELECT COUNT(*) c FROM messages'),
    files: count('SELECT COUNT(*) c FROM files'),
    filesBytes: uploadsBytes(),
    online: onlineCount(),
  }));

  app.get<{ Querystring: { q?: string; offset?: string } }>('/api/admin/users', async (req) => {
    const q = escapeLike((req.query.q ?? '').trim().replace(/^@/, ''));
    const offset = Math.max(0, Number(req.query.offset) || 0);
    const rows = db
      .prepare(
        `SELECT * FROM users WHERE username LIKE @q ESCAPE '\\' OR (first_name || ' ' || last_name) LIKE @q ESCAPE '\\'
         ORDER BY id DESC LIMIT 50 OFFSET @offset`,
      )
      .all({ q: `%${q}%`, offset }) as UserRow[];
    return rows.map((r) => ({ ...userDTO(r), isBanned: !!r.is_banned, banReason: r.ban_reason, createdAt: r.created_at }));
  });

  app.post<{ Params: { id: string } }>('/api/admin/users/:id/ban', async (req) => {
    const u = getUserRow(intParam(req.params.id));
    if (!u) throw notFound(txt.errors.userNotFound);
    if (isAdmin(u)) throw forbidden(txt.errors.cannotBanAdmin);
    const { reason } = parse(banUserSchema, req.body);
    db.prepare('UPDATE users SET is_banned = 1, ban_reason = ? WHERE id = ?').run(reason, u.id);
    toUser(u.id, EV.accountBanned, { reason });
    disconnectUser(u.id);
    return { ok: true };
  });

  app.post<{ Params: { id: string } }>('/api/admin/users/:id/unban', async (req) => {
    const u = getUserRow(intParam(req.params.id));
    if (!u) throw notFound(txt.errors.userNotFound);
    db.prepare(`UPDATE users SET is_banned = 0, ban_reason = '' WHERE id = ?`).run(u.id);
    return { ok: true };
  });

  app.post<{ Params: { id: string } }>('/api/admin/users/:id/logout', async (req) => {
    const u = getUserRow(intParam(req.params.id));
    if (!u) throw notFound(txt.errors.userNotFound);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(u.id);
    toUser(u.id, EV.sessionRevoked, {});
    disconnectUser(u.id);
    return { ok: true };
  });

  app.get<{ Querystring: { q?: string } }>('/api/admin/groups', async (req) => {
    const q = escapeLike((req.query.q ?? '').trim().replace(/^@/, ''));
    const rows = db
      .prepare(
        `SELECT c.*,
           (SELECT COUNT(*) FROM chat_members m WHERE m.chat_id = c.id) AS member_count,
           (SELECT COUNT(*) FROM messages x WHERE x.chat_id = c.id) AS message_count
         FROM chats c WHERE c.type IN ('group', 'channel') AND (c.title LIKE @q ESCAPE '\\' OR COALESCE(c.public_username, '') LIKE @q ESCAPE '\\')
         ORDER BY c.last_activity_at DESC LIMIT 100`,
      )
      .all({ q: `%${q}%` }) as (ChatRow & { member_count: number; message_count: number })[];
    const owners = usersByIds(rows.map((r) => r.owner_id).filter((x): x is number => x != null));
    return rows.map((r) => ({
      id: r.id,
      type: r.type,
      title: r.title,
      avatarFileId: r.avatar_file_id,
      isPublic: !!r.is_public,
      publicUsername: r.public_username,
      memberCount: r.member_count,
      messageCount: r.message_count,
      owner: r.owner_id && owners.has(r.owner_id) ? userDTO(owners.get(r.owner_id)!) : null,
      createdAt: r.created_at,
    }));
  });

  app.get('/api/admin/settings', async () => appStatus());

  app.put('/api/admin/settings', async (req) => {
    const patch = parse(adminSettingsSchema, req.body);
    updateSettings(patch);
    const status = appStatus();
    toAll(EV.appStatus, status);
    if (status.maintenance) {
      const admin = db.prepare('SELECT id FROM users WHERE username = ?').get(ADMIN_USERNAME) as { id: number } | undefined;
      await disconnectAllExcept(new Set(admin ? [admin.id] : []));
    }
    return status;
  });
}
