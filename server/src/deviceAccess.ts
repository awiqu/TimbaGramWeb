import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { MAX_ACCOUNTS_PREMIUM, type DeviceAccessDTO } from '@timba/shared';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { ACCOUNTS_COOKIE, SESSION_COOKIE, resolveToken } from './auth.js';
import { config } from './config.js';
import { db, now } from './db.js';
import { bannedDevice, deviceFromCookies } from './devices.js';
import { getSettings } from './settings.js';

declare module 'fastify' {
  interface FastifyContextConfig {
    skipDeviceAccess?: boolean;
  }
}

export const DEVICE_ACCESS_COOKIE = 'tg_device_access';
const TOKEN = /^[\w-]{43}$/;
const MAX_PENDING = 200;

function hash(value: string) {
  return createHash('sha256').update(value).digest();
}

function tokenHash(token: string | undefined): string | undefined {
  if (token && TOKEN.test(token)) return hash(token).toString('hex');
}

type Cookies = FastifyRequest['cookies'];

function approvedBrowser(cookies: Cookies): boolean {
  const key = tokenHash(cookies[DEVICE_ACCESS_COOKIE]);
  return key !== undefined && !!db.prepare(
    'SELECT 1 FROM device_access WHERE token_hash = ? AND approved_at IS NOT NULL',
  ).get(key);
}

function existingSession(cookies: Cookies): string | undefined {
  const cutoff = getSettings().deviceAccessClosedAt;
  if (!cutoff) return;
  const stashed = cookies[ACCOUNTS_COOKIE]?.split('.', MAX_ACCOUNTS_PREMIUM) ?? [];
  const device = deviceFromCookies(cookies);
  if (device && bannedDevice(device)) return;
  for (const token of [cookies[SESSION_COOKIE], ...stashed]) {
    if (!token || !TOKEN.test(token)) continue;
    const auth = resolveToken(token);
    if (auth && !auth.user.is_banned && !auth.user.is_bot && !auth.session.impersonator_id && auth.session.created_at <= cutoff) {
      return token;
    }
  }
}

export function deviceAccessAllowed(cookies: Cookies): boolean {
  return getSettings().registrationOpen || approvedBrowser(cookies) || !!existingSession(cookies);
}

function rememberBrowser(req: FastifyRequest, reply: FastifyReply, approve: boolean, legacyToken?: string) {
  const key = tokenHash(req.cookies[DEVICE_ACCESS_COOKIE]);
  if (key && db.prepare('SELECT 1 FROM device_access WHERE token_hash = ?').get(key)) {
    if (approve) {
      db.prepare('UPDATE device_access SET approved_at = ? WHERE token_hash = ? AND approved_at IS NULL').run(now(), key);
    }
    return;
  }

  // Parallel requests with the same old session must set the same approval cookie.
  const token = legacyToken
    ? hash('timbagram device approval\0' + legacyToken).toString('base64url')
    : randomBytes(32).toString('base64url');
  const at = now();
  db.transaction(() => {
    db.prepare(`INSERT INTO device_access (token_hash, user_agent, ip, requested_at, approved_at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(token_hash) DO NOTHING`)
      .run(tokenHash(token), (req.headers['user-agent'] ?? '').slice(0, 300), req.ip.slice(0, 64), at, approve ? at : null);
    if (!approve) {
      db.prepare(`DELETE FROM device_access WHERE approved_at IS NULL AND id <= (
        SELECT id FROM device_access WHERE approved_at IS NULL ORDER BY id DESC LIMIT 1 OFFSET ?
      )`).run(MAX_PENDING);
    }
  })();
  reply.setCookie(DEVICE_ACCESS_COOKIE, token, {
    path: '/',
    httpOnly: true,
    secure: req.protocol === 'https',
    sameSite: 'lax',
    maxAge: 365 * 86400,
  });
}

export function approveCurrentBrowser(req: FastifyRequest, reply: FastifyReply) {
  rememberBrowser(req, reply, true);
}

export function approveSignedInBrowser(req: FastifyRequest, reply: FastifyReply) {
  if (getSettings().registrationOpen) approveCurrentBrowser(req, reply);
}

export function denyDeviceAccess(reply: FastifyReply) {
  return reply.header('Cache-Control', 'no-store').code(403).type('text/plain').send('403 Forbidden');
}

export function enforceDeviceAccess(req: FastifyRequest, reply: FastifyReply) {
  if (req.routeOptions.config.skipDeviceAccess || getSettings().registrationOpen || approvedBrowser(req.cookies)) return;
  const session = existingSession(req.cookies);
  if (session) {
    rememberBrowser(req, reply, true, session);
    return;
  }
  const pathname = req.url.split('?', 1)[0];
  const dest = req.headers['sec-fetch-dest'];
  const document = (dest === undefined || dest === 'document') && !pathname.startsWith('/api/');
  if (req.method === 'GET' && (document || pathname === '/api/device-access/check')) {
    rememberBrowser(req, reply, false);
  }
  return denyDeviceAccess(reply);
}

export function validDeviceAccessCode(code: unknown): boolean {
  return !!config.deviceAccessCode && typeof code === 'string' && code.length <= 256 &&
    timingSafeEqual(hash(code), hash(config.deviceAccessCode));
}

export function listDeviceAccess(): DeviceAccessDTO[] {
  return db.prepare(`
    SELECT id, user_agent AS userAgent, ip, requested_at AS requestedAt, approved_at AS approvedAt
    FROM device_access ORDER BY approved_at IS NOT NULL, id DESC LIMIT ?
  `).all(MAX_PENDING + 50) as DeviceAccessDTO[];
}

export function approveDeviceAccess(id: number): boolean {
  return db.prepare('UPDATE device_access SET approved_at = COALESCE(approved_at, ?) WHERE id = ?').run(now(), id).changes > 0;
}
