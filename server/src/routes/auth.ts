import {
  ADMIN_USERNAME,
  EV,
  type MeDTO,
  changePasswordSchema,
  loginSchema,
  prefsSchema,
  privacySchema,
  registerSchema,
  updateProfileSchema,
} from '@timba/shared';
import type { FastifyInstance } from 'fastify';
import {
  ADMIN_RETURN_COOKIE,
  SESSION_COOKIE,
  type SessionRow,
  assertAccess,
  createSession,
  deleteSession,
  hashPassword,
  isAdmin,
  rateLimit,
  requireAuth,
  resolveToken,
  setSessionCookie,
  verifyPassword,
} from '../auth.js';
import { db, now } from '../db.js';
import { HttpError, badRequest, conflict, forbidden, notFound, unauthorized } from '../errors.js';
import { disconnectSessions, toAll } from '../realtime.js';
import { type UserRow, getUserByUsername, getUserRow, isPremium, parsePrivacy, userDTO } from '../serialize.js';
import { premiumPending } from '../premium.js';
import { isUsernameTaken } from '../services/chats.js';
import { requireOwnPhoto } from '../services/files.js';
import { appStatus, getSettings } from '../settings.js';
import { bankSettings, ensureAccount } from '../bank/bank.js';
import { botSay } from '../services/support.js';
import { parse } from '../util.js';
import { labelsDTO } from '../labels.js';
import { txt } from '../strings.js';

function phoneTaken(phone: string, exceptId = 0) {
  return !!db.prepare('SELECT 1 FROM users WHERE phone = ? AND id != ?').get(phone, exceptId);
}

export function meDTO(u: UserRow, session?: Pick<SessionRow, 'impersonator_id'>): MeDTO {
  const impersonator = session?.impersonator_id ? getUserRow(session.impersonator_id) : undefined;
  return {
    ...userDTO(u, { self: true }),
    isAdmin: isAdmin(u),
    impersonator: impersonator?.username ?? null,
    prefs: JSON.parse(u.prefs || '{}'),
    privacy: parsePrivacy(u),
    phone: u.phone,
    premiumUntil: isPremium(u) ? u.premium_until : null,
    premiumPending: premiumPending(u.id),
  };
}

/** The user's own sessions; the admin signed in as the user is not listed and not revoked. */
async function revokeOthers(userId: number, keepSessionId: string) {
  const where = 'user_id = ? AND id != ? AND impersonator_id IS NULL';
  const ids = (db.prepare(`SELECT id FROM sessions WHERE ${where}`).all(userId, keepSessionId) as { id: string }[]).map(
    (r) => r.id,
  );
  db.prepare(`DELETE FROM sessions WHERE ${where}`).run(userId, keepSessionId);
  await disconnectSessions(new Set(ids), EV.sessionRevoked);
}

/** Every new user gets a PupsoBank account with the starting balance. */
function openBankAccount(user: UserRow) {
  try {
    if (ensureAccount(user)) botSay('bank', user, txt.bank.welcome(bankSettings().startBalance));
  } catch {
    // the bank being unavailable must not break the sign-up; the account opens on first visit
  }
}

export default async function authRoutes(app: FastifyInstance) {
  app.get('/api/app/status', async () => appStatus());
  /** replaced interface texts; the login screen needs them too, so no session is required */
  app.get('/api/app/labels', async () => labelsDTO());

  app.post('/api/auth/register', async (req, reply) => {
    rateLimit(`reg:${req.ip}`, 10, 10 * 60_000);
    const s = getSettings();
    if (!s.registrationOpen) throw forbidden(txt.errors.registrationClosed, 'registration_closed');
    if (s.maintenance) throw new HttpError(503, 'maintenance', s.maintenanceMessage);
    const body = parse(registerSchema, req.body);
    if (body.username.toLowerCase() === ADMIN_USERNAME || isUsernameTaken(body.username)) {
      throw conflict(txt.errors.usernameTaken, 'username_taken');
    }
    if (body.phone && phoneTaken(body.phone)) throw conflict(txt.errors.phoneTaken, 'phone_taken');
    const res = db
      .prepare('INSERT INTO users (username, first_name, last_name, password_hash, created_at, phone) VALUES (?, ?, ?, ?, ?, ?)')
      .run(body.username, body.firstName, body.lastName, await hashPassword(body.password), now(), body.phone || null);
    const user = getUserRow(Number(res.lastInsertRowid))!;
    setSessionCookie(reply, createSession(user.id, req.headers['user-agent'] ?? '', req.ip));
    openBankAccount(user);
    return meDTO(user);
  });

  app.post('/api/auth/login', async (req, reply) => {
    rateLimit(`login:${req.ip}`, 20, 5 * 60_000);
    const body = parse(loginSchema, req.body);
    const user = getUserByUsername(body.username);
    if (!user || !(await verifyPassword(user.password_hash, body.password))) {
      throw new HttpError(401, 'invalid_credentials', txt.errors.invalidCredentials);
    }
    assertAccess(user);
    setSessionCookie(reply, createSession(user.id, req.headers['user-agent'] ?? '', req.ip));
    return meDTO(user);
  });

  app.post('/api/auth/logout', async (req, reply) => {
    const auth = resolveToken(req.cookies[SESSION_COOKIE]);
    if (auth) deleteSession(auth.session.id);
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    reply.clearCookie(ADMIN_RETURN_COOKIE, { path: '/' });
    return { ok: true };
  });

  app.get('/api/auth/me', async (req) => {
    const auth = resolveToken(req.cookies[SESSION_COOKIE]);
    if (!auth) throw unauthorized();
    assertAccess(auth.user, auth.session);
    return meDTO(auth.user, auth.session);
  });

  /** The admin stops acting as a user and gets their own session back. */
  app.post('/api/auth/impersonate/return', async (req, reply) => {
    const auth = resolveToken(req.cookies[SESSION_COOKIE]);
    const admin = resolveToken(req.cookies[ADMIN_RETURN_COOKIE]);
    if (auth?.session.impersonator_id) deleteSession(auth.session.id);
    reply.clearCookie(ADMIN_RETURN_COOKIE, { path: '/' });
    if (!admin || !isAdmin(admin.user)) {
      reply.clearCookie(SESSION_COOKIE, { path: '/' });
      throw unauthorized();
    }
    setSessionCookie(reply, req.cookies[ADMIN_RETURN_COOKIE]!);
    return meDTO(admin.user, admin.session);
  });

  app.patch('/api/me', { preHandler: requireAuth }, async (req) => {
    const user = req.auth.user;
    const body = parse(updateProfileSchema, req.body);
    if (body.username && body.username.toLowerCase() !== user.username.toLowerCase()) {
      if (isAdmin(user)) throw forbidden(txt.errors.adminUsernameLocked);
      if (body.username.toLowerCase() === ADMIN_USERNAME || isUsernameTaken(body.username, undefined, user.id)) {
        throw conflict(txt.errors.usernameTaken, 'username_taken');
      }
    }
    if (body.avatarFileId) requireOwnPhoto(body.avatarFileId, user);
    if (body.phone !== undefined) {
      if (body.phone && phoneTaken(body.phone, user.id)) throw conflict(txt.errors.phoneTaken, 'phone_taken');
      db.prepare('UPDATE users SET phone = ? WHERE id = ?').run(body.phone || null, user.id);
    }
    db.prepare(
      `UPDATE users SET username = COALESCE(?, username), first_name = COALESCE(?, first_name),
       last_name = COALESCE(?, last_name), bio = COALESCE(?, bio),
       avatar_file_id = CASE WHEN ? THEN ? ELSE avatar_file_id END WHERE id = ?`,
    ).run(
      body.username ?? null,
      body.firstName ?? null,
      body.lastName ?? null,
      body.bio ?? null,
      body.avatarFileId !== undefined ? 1 : 0,
      body.avatarFileId ?? null,
      user.id,
    );
    const updated = getUserRow(user.id)!;
    toAll(EV.userUpdate, userDTO(updated));
    return meDTO(updated, req.auth.session);
  });

  app.put('/api/me/prefs', { preHandler: requireAuth }, async (req) => {
    const prefs = parse(prefsSchema, req.body);
    db.prepare('UPDATE users SET prefs = ? WHERE id = ?').run(JSON.stringify(prefs), req.auth.user.id);
    return { ok: true };
  });

  app.put('/api/me/privacy', { preHandler: requireAuth }, async (req) => {
    const user = req.auth.user;
    const privacy = { ...parsePrivacy(user), ...parse(privacySchema, req.body) };
    db.prepare('UPDATE users SET privacy = ? WHERE id = ?').run(JSON.stringify(privacy), user.id);
    const updated = getUserRow(user.id)!;
    // everybody else sees the user through the new settings
    toAll(EV.userUpdate, userDTO(updated));
    return meDTO(updated, req.auth.session);
  });

  app.post('/api/me/password', { preHandler: requireAuth }, async (req) => {
    const body = parse(changePasswordSchema, req.body);
    if (!(await verifyPassword(req.auth.user.password_hash, body.oldPassword))) {
      throw badRequest(txt.errors.wrongPassword);
    }
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(await hashPassword(body.newPassword), req.auth.user.id);
    await revokeOthers(req.auth.user.id, req.auth.session.id);
    return { ok: true };
  });

  app.get('/api/me/sessions', { preHandler: requireAuth }, async (req) => {
    const rows = db
      .prepare('SELECT * FROM sessions WHERE user_id = ? AND (impersonator_id IS NULL OR id = ?) ORDER BY last_used_at DESC')
      .all(req.auth.user.id, req.auth.session.id) as {
      id: string;
      user_agent: string;
      ip: string;
      created_at: number;
      last_used_at: number;
    }[];
    return rows.map((r) => ({
      id: r.id,
      userAgent: r.user_agent,
      ip: r.ip,
      createdAt: r.created_at,
      lastUsedAt: r.last_used_at,
      current: r.id === req.auth.session.id,
    }));
  });

  app.delete<{ Params: { id: string } }>('/api/me/sessions/:id', { preHandler: requireAuth }, async (req) => {
    const r = db
      .prepare('DELETE FROM sessions WHERE id = ? AND user_id = ? AND impersonator_id IS NULL')
      .run(req.params.id, req.auth.user.id);
    if (!r.changes) throw notFound(txt.errors.sessionNotFound);
    await disconnectSessions(new Set([req.params.id]), EV.sessionRevoked);
    return { ok: true };
  });

  app.delete('/api/me/sessions', { preHandler: requireAuth }, async (req) => {
    await revokeOthers(req.auth.user.id, req.auth.session.id);
    return { ok: true };
  });
}
