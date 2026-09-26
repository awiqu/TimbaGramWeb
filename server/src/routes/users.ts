import type { FastifyInstance } from 'fastify';
import { requireAuth } from '../auth.js';
import { db } from '../db.js';
import { notFound } from '../errors.js';
import type { ChatRow } from '../permissions.js';
import { type UserRow, getUserByUsername, getUserRow, userDTO } from '../serialize.js';
import { chatDTO } from '../services/chats.js';
import { intParam } from '../util.js';
import { txt } from '../strings.js';

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

export default async function userRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireAuth);

  app.get<{ Querystring: { q?: string } }>('/api/search', async (req) => {
    const q = (req.query.q ?? '').trim().replace(/^@/, '');
    if (!q) return { users: [], groups: [] };
    const like = escapeLike(q);
    const users = db
      .prepare(
        `SELECT * FROM users WHERE is_banned = 0 AND (
           username LIKE @prefix ESCAPE '\\' OR (first_name || ' ' || last_name) LIKE @any ESCAPE '\\')
         ORDER BY CASE WHEN username = @q THEN 0 ELSE 1 END, username LIMIT 20`,
      )
      .all({ prefix: `${like}%`, any: `%${like}%`, q }) as UserRow[];
    const groups = db
      .prepare(
        `SELECT * FROM chats WHERE type IN ('group', 'channel') AND is_public = 1 AND (
           public_username LIKE @prefix ESCAPE '\\' OR title LIKE @any ESCAPE '\\') LIMIT 20`,
      )
      .all({ prefix: `${like}%`, any: `%${like}%` }) as ChatRow[];
    return {
      users: users.map(userDTO),
      groups: groups.map((g) => chatDTO(g, req.auth.user)),
    };
  });

  app.get<{ Params: { id: string } }>('/api/users/:id', async (req) => {
    const u = getUserRow(intParam(req.params.id));
    if (!u) throw notFound(txt.errors.userNotFound);
    return userDTO(u);
  });

  app.get<{ Params: { username: string } }>('/api/resolve/:username', async (req) => {
    const name = req.params.username.replace(/^@/, '');
    const u = getUserByUsername(name);
    if (u) return { type: 'user', user: userDTO(u) };
    const c = db.prepare(`SELECT * FROM chats WHERE public_username = ? AND is_public = 1`).get(name) as
      | ChatRow
      | undefined;
    if (c) return { type: 'group', chat: chatDTO(c, req.auth.user) };
    throw notFound(txt.errors.notFound);
  });
}
