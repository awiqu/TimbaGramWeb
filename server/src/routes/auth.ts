import {
  ADMIN_USERNAME,
  bindEmailConfirmSchema,
  bindEmailSendCodeSchema,
  changePasswordSchema,
  changePasswordSendCodeSchema,
  EV,
  isBotUsername,
  loginSchema,
  maskEmail,
  MAX_ACCOUNTS,
  MAX_ACCOUNTS_PREMIUM,
  passwordResetConfirmSchema,
  passwordResetSendCodeSchema,
  passwordResetVerifySchema,
  prefsSchema,
  privacySchema,
  registerSchema,
  registerSendCodeSchema,
  type AccountDTO,
  type MeDTO,
  updateProfileSchema,
} from '@timba/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  ACCOUNTS_COOKIE,
  ADMIN_RETURN_COOKIE,
  type Auth,
  SESSION_COOKIE,
  type SessionRow,
  adminPermissionsOf,
  assertAccess,
  createSession,
  deleteSession,
  hashPassword,
  isAdmin,
  isSuperAdmin,
  rateLimit,
  readAccounts,
  requireAuth,
  resolveToken,
  setSessionCookie,
  verifyPassword,
  writeAccounts,
} from '../auth.js';
import { browserTrusted, challengeUser, forgetBrowsers, loginChallenge, trustBrowser } from '../twoFactor.js';
import { config, isSmtpConfigured } from '../config.js';
import { db, now } from '../db.js';
import { approveSignedInBrowser } from '../deviceAccess.js';
import { assertDevice, touchDevice } from '../devices.js';
import { HttpError, badRequest, conflict, forbidden, notFound, unauthorized } from '../errors.js';
import { sendVerificationCode, verifyEmailCode } from '../mailer.js';
import { notMutedSql } from '../permissions.js';
import { connectedUserIds, disconnectSessions, toAll, toUser } from '../realtime.js';
import { type UserRow, getUserByIdentifier, getUserRow, isPremium, parsePrivacy, userDTO, userDTOFor } from '../serialize.js';
import { premiumPending } from '../premium.js';
import { profileExtras } from '../profile.js';
import { isUsernameTaken } from '../services/chats.js';
import { requireOwnPhoto } from '../services/files.js';
import { appStatus, getSettings } from '../settings.js';
import { bankSettings, ensureAccount, premiumBonusAt } from '../bank/bank.js';
import { notify } from '../notifications.js';
import { parse } from '../util.js';
import { labelsDTO } from '../labels.js';
import { txt } from '../strings.js';

function forgetLoginChallenges(uid: number) { db.prepare('DELETE FROM login_challenges WHERE user_id=?').run(uid); }

function phoneTaken(phone: string, exceptId = 0) {
  return !!db.prepare('SELECT 1 FROM users WHERE phone = ? AND id != ?').get(phone, exceptId);
}

export function emailTaken(email: string, exceptId = 0) {
  const norm = email.trim().toLowerCase();
  if (!norm) return false;
  return !!db.prepare('SELECT 1 FROM users WHERE email = ? AND id != ?').get(norm, exceptId);
}

export function requestOrigin(req: FastifyRequest): string | null {
  if (config.publicUrl) return config.publicUrl;
  const origin = req.headers.origin;
  if (typeof origin === 'string' && /^https?:\/\//i.test(origin)) return origin.replace(/\/+$/, '');
  const host = req.headers['x-forwarded-host'] ?? req.headers.host;
  if (typeof host === 'string' && host.trim()) {
    const proto = req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
    return `${proto}://${host.split(',')[0]!.trim()}`;
  }
  return null;
}

export function meDTO(u: UserRow, session?: Pick<SessionRow, 'impersonator_id'>): MeDTO {
  const impersonator = session?.impersonator_id ? getUserRow(session.impersonator_id) : undefined;
  return {
    ...userDTO(u, { self: true }),
    ...profileExtras(u.id),
    isAdmin: isAdmin(u),
    isSuperAdmin: isSuperAdmin(u),
    adminPermissions: adminPermissionsOf(u),
    impersonator: impersonator?.username ?? null,
    prefs: JSON.parse(u.prefs || '{}'),
    privacy: parsePrivacy(u),
    phone: u.phone,
    email: u.email ?? null,
    email2fa: !!u.email_2fa,
    premiumUntil: isPremium(u) ? u.premium_until : null,
    premiumPending: premiumPending(u.id),
    premiumBonusAt: premiumBonusAt(u),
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
    // no word about starting coins when the panel gives none
    const start = bankSettings().startBalance;
    if (ensureAccount(user) && start > 0) notify('bank', user.id, txt.bank.welcome(start));
  } catch {
    // the bank being unavailable must not break the sign-up; the account opens on first visit
  }
}

/** Unread messages of a signed-in account that is not open right now (chats with notifications on). */
function accountUnread(userId: number): number {
  const r = db
    .prepare(
      `SELECT COUNT(*) c FROM messages m JOIN chat_members cm ON cm.chat_id = m.chat_id AND cm.user_id = ?
       WHERE m.id > cm.last_read_id AND m.thread_id IS NULL AND (m.sender_id IS NULL OR m.sender_id != ?)
       AND ${notMutedSql('cm')} AND (cm.muted_until IS NULL OR cm.muted_until < ?)`,
    )
    .get(userId, userId, now()) as { c: number };
  return r.c;
}

/** The other accounts of this browser that are still signed in, one per user, never the current one. */
function stashedAccounts(req: FastifyRequest, current: Auth | null): { token: string; auth: Auth }[] {
  const seen = new Set(current ? [current.user.id] : []);
  const out: { token: string; auth: Auth }[] = [];
  for (const token of readAccounts(req)) {
    const auth = resolveToken(token);
    if (!auth || auth.session.impersonator_id || seen.has(auth.user.id)) continue;
    seen.add(auth.user.id);
    out.push({ token, auth });
  }
  return out;
}

/** After a sign-in: the new account leaves the waiting list, an older session of the same user is closed. */
function settleAccounts(req: FastifyRequest, reply: FastifyReply, userId: number) {
  if (!req.cookies[ACCOUNTS_COOKIE]) return;
  const rest = stashedAccounts(req, null).filter((a) => {
    if (a.auth.user.id !== userId) return true;
    deleteSession(a.auth.session.id);
    return false;
  });
  writeAccounts(
    reply,
    rest.map((a) => a.token),
  );
}

export default async function authRoutes(app: FastifyInstance) {
  app.get('/api/app/status', async () => appStatus());
  /** replaced interface texts; the login screen needs them too, so no session is required */
  app.get('/api/app/labels', async () => labelsDTO());

  app.post('/api/auth/register/send-code', async (req) => {
    rateLimit(`reg-code:${req.ip}`, 15, 10 * 60_000);
    assertDevice(req.deviceId);
    const s = getSettings();
    if (!s.registrationOpen) throw forbidden(txt.errors.registrationClosed, 'registration_closed');
    if (s.maintenance) throw new HttpError(503, 'maintenance', s.maintenanceMessage);
    const body = parse(registerSendCodeSchema, req.body);
    if (body.username.toLowerCase() === ADMIN_USERNAME || isUsernameTaken(body.username)) {
      throw conflict(txt.errors.usernameTaken, 'username_taken');
    }
    if (isBotUsername(body.username)) throw conflict(txt.bots.usernameReserved, 'username_reserved');
    if (body.phone && phoneTaken(body.phone)) throw conflict(txt.errors.phoneTaken, 'phone_taken');
    if (emailTaken(body.email)) throw conflict('Эта почта уже привязана к другому аккаунту', 'email_taken');

    const sent = await sendVerificationCode({
      email: body.email,
      purpose: 'register',
      recipientName: body.firstName || body.username,
      siteOrigin: requestOrigin(req),
    });
    return { ok: true, email: body.email, ...sent };
  });

  app.post('/api/auth/register', async (req, reply) => {
    rateLimit(`reg:${req.ip}`, 10, 10 * 60_000);
    // a banned device cannot open new accounts
    assertDevice(req.deviceId);
    const s = getSettings();
    if (!s.registrationOpen) throw forbidden(txt.errors.registrationClosed, 'registration_closed');
    if (s.maintenance) throw new HttpError(503, 'maintenance', s.maintenanceMessage);
    const body = parse(registerSchema, req.body);
    if (body.username.toLowerCase() === ADMIN_USERNAME || isUsernameTaken(body.username)) {
      throw conflict(txt.errors.usernameTaken, 'username_taken');
    }
    // «…bot» is for bots only, so nobody passes for one
    if (isBotUsername(body.username)) throw conflict(txt.bots.usernameReserved, 'username_reserved');
    if (body.phone && phoneTaken(body.phone)) throw conflict(txt.errors.phoneTaken, 'phone_taken');

    let verifiedEmail: string | null = null;
    let emailVerifiedAt: number | null = null;
    if (isSmtpConfigured()) {
      if (!body.email || !body.code) {
        throw badRequest('Подтвердите адрес электронной почты кодом из письма', 'email_verification_required');
      }
      if (emailTaken(body.email)) throw conflict('Эта почта уже привязана к другому аккаунту', 'email_taken');
      verifyEmailCode({ email: body.email, purpose: 'register', code: body.code, consume: true });
      verifiedEmail = body.email;
      emailVerifiedAt = now();
    } else if (body.email) {
      if (emailTaken(body.email)) throw conflict('Эта почта уже привязана к другому аккаунту', 'email_taken');
      verifiedEmail = body.email;
      emailVerifiedAt = now();
    }

    const res = db
      .prepare(
        `INSERT INTO users (username, first_name, last_name, password_hash, created_at, phone, email, email_verified_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        body.username,
        body.firstName,
        body.lastName,
        await hashPassword(body.password),
        now(),
        body.phone || null,
        verifiedEmail,
        emailVerifiedAt,
      );
    const user = getUserRow(Number(res.lastInsertRowid))!;
    touchDevice(req.deviceId, user.id, req.headers['user-agent'] ?? '', req.ip, true);
    setSessionCookie(reply, createSession(user.id, req.headers['user-agent'] ?? '', req.ip));
    approveSignedInBrowser(req, reply);
    settleAccounts(req, reply, user.id);
    openBankAccount(user);
    return meDTO(user);
  });

  app.post('/api/auth/login', async (req, reply) => {
    rateLimit(`login:${req.ip}`, 20, 5 * 60_000);
    const body = parse(loginSchema, req.body);
    // guessing one account's password from many addresses is slowed down too
    rateLimit(`login-user:${body.username.replace(/^@/, '').toLowerCase()}`, 30, 10 * 60_000);
    const user = getUserByIdentifier(body.username);
    // bots have no password: they work through their token
    if (!user || user.is_bot || !(await verifyPassword(user.password_hash, body.password))) {
      throw new HttpError(401, 'invalid_credentials', txt.errors.invalidCredentials);
    }
    assertAccess(user);
    // no signing in to other accounts from a banned device (the admin is exempt)
    assertDevice(req.deviceId, user);
    if (user.email_2fa && !browserTrusted(req, user.id)) return { ...await loginChallenge(req, user), maskedEmail: maskEmail(user.email!) };
    touchDevice(req.deviceId, user.id, req.headers['user-agent'] ?? '', req.ip, true);
    setSessionCookie(reply, createSession(user.id, req.headers['user-agent'] ?? '', req.ip));
    approveSignedInBrowser(req, reply);
    settleAccounts(req, reply, user.id);
    return meDTO(user);
  });

  app.post('/api/auth/login/verify', async (req, reply) => {
    rateLimit(`2fa-verify:${req.ip}`, 20, 600_000);
    const b = parse(z.object({ challenge: z.string().min(32).max(64), code: z.string().regex(/^\d{6}$/), remember: z.boolean().default(false) }), req.body);
    const user = getUserRow(challengeUser(req, b.challenge))!;
    assertAccess(user); assertDevice(req.deviceId, user);
    verifyEmailCode({ email: user.email!, purpose: 'login_2fa', code: b.code, consume: true });
    forgetLoginChallenges(user.id);
    if (b.remember) trustBrowser(reply, user.id);
    touchDevice(req.deviceId, user.id, req.headers['user-agent'] ?? '', req.ip, true);
    setSessionCookie(reply, createSession(user.id, req.headers['user-agent'] ?? '', req.ip));
    approveSignedInBrowser(req, reply);
    settleAccounts(req, reply, user.id);
    return meDTO(user);
  });
  app.post('/api/auth/login/resend', async req => {
    rateLimit(`2fa-resend:${req.ip}`, 10, 600_000);
    const b = parse(z.object({ challenge: z.string().min(32).max(64) }), req.body);
    const user = getUserRow(challengeUser(req, b.challenge))!;
    assertAccess(user); assertDevice(req.deviceId, user);
    return { ...await loginChallenge(req, user), maskedEmail: maskEmail(user.email!) };
  });
  app.post('/api/me/2fa/send-code', { preHandler: requireAuth }, async req => {
    rateLimit(`2fa-manage:${req.auth.user.id}`, 10, 600_000);
    const user = req.auth.user;
    if (req.auth.session.impersonator_id) throw forbidden();
    if (!user.email || !user.email_verified_at) throw badRequest(txt.enhance.emailRequired);
    return sendVerificationCode({ email: user.email, purpose: 'manage_2fa', userId: user.id, recipientName: user.first_name });
  });
  app.put('/api/me/2fa', { preHandler: requireAuth }, async req => {
    rateLimit(`2fa-toggle:${req.auth.user.id}`, 20, 600_000);
    if (req.auth.session.impersonator_id) throw forbidden();
    const b = parse(z.object({ enabled: z.boolean(), code: z.string().regex(/^\d{6}$/) }), req.body);
    const user = req.auth.user;
    if (!user.email || !user.email_verified_at) throw badRequest(txt.enhance.emailRequired);
    verifyEmailCode({ email: user.email, purpose: 'manage_2fa', code: b.code, consume: true });
    db.prepare('UPDATE users SET email_2fa=? WHERE id=?').run(Number(b.enabled), user.id);
    forgetBrowsers(user.id);
    return meDTO(getUserRow(user.id)!, req.auth.session);
  });
  app.delete('/api/me/2fa/trusted', { preHandler: requireAuth }, async req => {
    if (req.auth.session.impersonator_id) throw forbidden();
    forgetBrowsers(req.auth.user.id); return { ok: true };
  });

  app.post('/api/auth/password-reset/send-code', async (req) => {
    rateLimit(`pwreset:${req.ip}`, 12, 10 * 60_000);
    const body = parse(passwordResetSendCodeSchema, req.body);
    rateLimit(`pwreset-id:${body.identifier.replace(/^@/, '').toLowerCase()}`, 10, 10 * 60_000);
    const user = getUserByIdentifier(body.identifier);
    if (!user || user.is_bot) {
      throw notFound('Аккаунт с таким именем или почтой не найден');
    }
    assertAccess(user);
    assertDevice(req.deviceId, user);
    if (!user.email) {
      throw badRequest('К этому аккаунту ещё не привязана почта — обратитесь к администратору', 'no_email_bound');
    }
    const sent = await sendVerificationCode({
      email: user.email,
      purpose: 'reset_password',
      userId: user.id,
      recipientName: user.first_name || user.username,
      siteOrigin: requestOrigin(req),
    });
    return { ok: true, maskedEmail: maskEmail(user.email), ...sent };
  });

  app.post('/api/auth/password-reset/verify', async (req) => {
    rateLimit(`pwreset-verify:${req.ip}`, 20, 10 * 60_000);
    const body = parse(passwordResetVerifySchema, req.body);
    const user = getUserByIdentifier(body.identifier);
    if (!user || user.is_bot || !user.email) {
      throw notFound('Аккаунт с таким именем или почтой не найден');
    }
    verifyEmailCode({ email: user.email, purpose: 'reset_password', code: body.code, consume: false });
    return { ok: true };
  });

  app.post('/api/auth/password-reset/confirm', async (req, reply) => {
    rateLimit(`pwreset-confirm:${req.ip}`, 15, 10 * 60_000);
    const body = parse(passwordResetConfirmSchema, req.body);
    const user = getUserByIdentifier(body.identifier);
    if (!user || user.is_bot || !user.email) {
      throw notFound('Аккаунт с таким именем или почтой не найден');
    }
    assertAccess(user);
    assertDevice(req.deviceId, user);
    verifyEmailCode({ email: user.email, purpose: 'reset_password', code: body.code, consume: true });
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(await hashPassword(body.newPassword), user.id);
    forgetBrowsers(user.id);
    // Revoke all previous sessions of this user before opening the fresh session
    await revokeOthers(user.id, '');
    const updated = getUserRow(user.id)!;
    touchDevice(req.deviceId, updated.id, req.headers['user-agent'] ?? '', req.ip, true);
    setSessionCookie(reply, createSession(updated.id, req.headers['user-agent'] ?? '', req.ip));
    approveSignedInBrowser(req, reply);
    settleAccounts(req, reply, updated.id);
    return meDTO(updated);
  });

  /** Signs out of the open account; the next account of this browser, if any, opens instead. */
  app.post('/api/auth/logout', async (req, reply) => {
    const auth = resolveToken(req.cookies[SESSION_COOKIE]);
    if (auth) deleteSession(auth.session.id);
    reply.clearCookie(ADMIN_RETURN_COOKIE, { path: '/' });
    const [next, ...rest] = stashedAccounts(req, null);
    writeAccounts(
      reply,
      rest.map((a) => a.token),
    );
    if (next) {
      setSessionCookie(reply, next.token);
      return { ok: true, switched: true };
    }
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true, switched: false };
  });

  /** Every account signed in on this browser, the open one first. Works signed out too (the login page lists them). */
  app.get('/api/auth/accounts', async (req, reply): Promise<AccountDTO[]> => {
    const current = resolveToken(req.cookies[SESSION_COOKIE]);
    const stashed = stashedAccounts(req, current);
    if (stashed.length !== readAccounts(req).length) {
      writeAccounts(
        reply,
        stashed.map((a) => a.token),
      );
    }
    const list: AccountDTO[] = [];
    if (current) list.push({ ...userDTO(current.user, { self: true }), current: true, unread: 0 });
    for (const a of stashed) list.push({ ...userDTO(a.auth.user, { self: true }), current: false, unread: accountUnread(a.auth.user.id) });
    return list;
  });

  /** "Add account": the open account waits in the list, the browser shows the login page. */
  app.post('/api/auth/accounts/add', { preHandler: requireAuth }, async (req, reply) => {
    if (req.auth.session.impersonator_id) throw forbidden(txt.errors.accountsImpersonating);
    const stashed = stashedAccounts(req, req.auth);
    const limit = isPremium(req.auth.user) ? MAX_ACCOUNTS_PREMIUM : MAX_ACCOUNTS;
    if (stashed.length + 1 >= limit) throw forbidden(txt.errors.accountsLimit(limit), 'accounts_limit');
    writeAccounts(reply, [req.cookies[SESSION_COOKIE]!, ...stashed.map((a) => a.token)]);
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true };
  });

  /** Open another account of this browser; the one open now waits in the list. */
  app.post('/api/auth/accounts/switch', async (req, reply) => {
    const { userId } = parse(z.object({ userId: z.number().int() }), req.body);
    const current = resolveToken(req.cookies[SESSION_COOKIE]);
    if (current?.session.impersonator_id) throw forbidden(txt.errors.accountsImpersonating);
    const stashed = stashedAccounts(req, current);
    const target = stashed.find((a) => a.auth.user.id === userId);
    if (!target) throw notFound(txt.errors.accountNotFound);
    const rest = stashed.filter((a) => a !== target).map((a) => a.token);
    writeAccounts(reply, current ? [req.cookies[SESSION_COOKIE]!, ...rest] : rest);
    setSessionCookie(reply, target.token);
    return { ok: true };
  });

  app.get('/api/auth/me', async (req, reply) => {
    const auth = resolveToken(req.cookies[SESSION_COOKIE]);
    if (!auth) throw unauthorized();
    assertAccess(auth.user, auth.session);
    assertDevice(req.deviceId, auth.user, auth.session);
    if (!req.deviceFresh && !auth.session.impersonator_id) {
      touchDevice(req.deviceId, auth.user.id, req.headers['user-agent'] ?? '', req.ip);
    }
    if (!auth.session.impersonator_id) approveSignedInBrowser(req, reply);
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
      if (user.username.toLowerCase() === ADMIN_USERNAME) throw forbidden(txt.errors.adminUsernameLocked);
      if (body.username.toLowerCase() === ADMIN_USERNAME || isUsernameTaken(body.username, undefined, user.id)) {
        throw conflict(txt.errors.usernameTaken, 'username_taken');
      }
      if (isBotUsername(body.username) && !user.is_bot) throw conflict(txt.bots.usernameReserved, 'username_reserved');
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
    for (const viewerId of connectedUserIds()) toUser(viewerId, EV.userUpdate, userDTOFor(updated, viewerId));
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
    for (const viewerId of connectedUserIds()) toUser(viewerId, EV.userUpdate, userDTOFor(updated, viewerId));
    return meDTO(updated, req.auth.session);
  });

  app.post('/api/me/email/send-code', { preHandler: requireAuth }, async (req) => {
    rateLimit(`bind-email:${req.auth.user.id}`, 10, 10 * 60_000);
    if (req.auth.user.email_2fa) throw badRequest(txt.enhance.disable2faFirst);
    const body = parse(bindEmailSendCodeSchema, req.body);
    if (req.auth.user.email && req.auth.user.email.toLowerCase() === body.email.toLowerCase()) {
      throw badRequest('Эта почта уже привязана к вашему аккаунту');
    }
    if (emailTaken(body.email, req.auth.user.id)) {
      throw conflict('Эта почта уже привязана к другому аккаунту', 'email_taken');
    }
    const sent = await sendVerificationCode({
      email: body.email,
      purpose: 'bind_email',
      userId: req.auth.user.id,
      recipientName: req.auth.user.first_name || req.auth.user.username,
      siteOrigin: requestOrigin(req),
    });
    return { ok: true, email: body.email, ...sent };
  });

  app.post('/api/me/email/confirm', { preHandler: requireAuth }, async (req) => {
    rateLimit(`bind-email-confirm:${req.auth.user.id}`, 20, 10 * 60_000);
    if (req.auth.user.email_2fa) throw badRequest(txt.enhance.disable2faFirst);
    const body = parse(bindEmailConfirmSchema, req.body);
    if (emailTaken(body.email, req.auth.user.id)) {
      throw conflict('Эта почта уже привязана к другому аккаунту', 'email_taken');
    }
    verifyEmailCode({ email: body.email, purpose: 'bind_email', code: body.code, consume: true });
    db.prepare('UPDATE users SET email = ?, email_verified_at = ? WHERE id = ?').run(body.email, now(), req.auth.user.id);
    const updated = getUserRow(req.auth.user.id)!;
    for (const viewerId of connectedUserIds()) toUser(viewerId, EV.userUpdate, userDTOFor(updated, viewerId));
    return meDTO(updated, req.auth.session);
  });

  app.post('/api/me/password/send-code', { preHandler: requireAuth }, async (req) => {
    rateLimit(`pw-code:${req.auth.user.id}`, 10, 10 * 60_000);
    const body = parse(changePasswordSendCodeSchema, req.body);
    if (!(await verifyPassword(req.auth.user.password_hash, body.oldPassword))) {
      throw badRequest(txt.errors.wrongPassword);
    }
    if (!req.auth.user.email) {
      throw badRequest('Сначала привяжите электронную почту в профиле', 'email_required');
    }
    const sent = await sendVerificationCode({
      email: req.auth.user.email,
      purpose: 'change_password',
      userId: req.auth.user.id,
      recipientName: req.auth.user.first_name || req.auth.user.username,
      siteOrigin: requestOrigin(req),
    });
    return { ok: true, maskedEmail: maskEmail(req.auth.user.email), ...sent };
  });

  app.post('/api/me/password', { preHandler: requireAuth }, async (req) => {
    const body = parse(changePasswordSchema, req.body);
    if (!(await verifyPassword(req.auth.user.password_hash, body.oldPassword))) {
      throw badRequest(txt.errors.wrongPassword);
    }
    if (isSmtpConfigured()) {
      if (!req.auth.user.email) {
        throw badRequest('Сначала привяжите электронную почту в профиле', 'email_required');
      }
      if (!body.code) {
        throw badRequest('Подтвердите смену пароля кодом из письма', 'email_verification_required');
      }
      verifyEmailCode({ email: req.auth.user.email, purpose: 'change_password', code: body.code, consume: true });
    }
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(await hashPassword(body.newPassword), req.auth.user.id);
    forgetBrowsers(req.auth.user.id);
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
    forgetBrowsers(req.auth.user.id);
    await revokeOthers(req.auth.user.id, req.auth.session.id);
    return { ok: true };
  });
}
