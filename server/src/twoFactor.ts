import crypto from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { db, now } from './db.js';
import { badRequest, unauthorized } from './errors.js';
import { sendVerificationCode } from './mailer.js';
import type { UserRow } from './serialize.js';
import { txt } from './strings.js';

const hash = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
const cookieName = (uid: number) => `tg_trusted_${uid}`;
export function browserTrusted(req: FastifyRequest, uid: number): boolean {
  const token = req.cookies[cookieName(uid)];
  return !!token && !!db.prepare('SELECT 1 FROM trusted_browsers WHERE token_hash=? AND user_id=? AND expires_at>?').get(hash(token), uid, now());
}
export function trustBrowser(reply: FastifyReply, uid: number) {
  const token = crypto.randomBytes(32).toString('base64url'); const days = 30;
  db.prepare('DELETE FROM trusted_browsers WHERE expires_at<=?').run(now());
  db.prepare('INSERT INTO trusted_browsers VALUES (?,?,?)').run(hash(token), uid, now()+days*86400_000);
  reply.setCookie(cookieName(uid), token, { path: '/', httpOnly: true, sameSite: 'lax', secure: reply.request.protocol === 'https', maxAge: days*86400 });
}
export function forgetBrowsers(uid: number) {
  db.prepare('DELETE FROM trusted_browsers WHERE user_id=?').run(uid);
  db.prepare('DELETE FROM login_challenges WHERE user_id=?').run(uid);
}
export async function loginChallenge(req: FastifyRequest, user: UserRow) {
  if (!user.email || !user.email_verified_at) throw badRequest(txt.enhance.emailRequired);
  const sent = await sendVerificationCode({ email: user.email, purpose: 'login_2fa', userId: user.id, recipientName: user.first_name });
  const challenge = crypto.randomBytes(32).toString('base64url');
  db.prepare('DELETE FROM login_challenges WHERE user_id=? OR expires_at<=?').run(user.id, now());
  db.prepare('INSERT INTO login_challenges VALUES (?,?,?,?)').run(hash(challenge), user.id, req.deviceId, now()+600_000);
  return { twoFactorRequired: true as const, challenge, ...sent };
}
export function challengeUser(req: FastifyRequest, token: string) {
  const row = db.prepare('SELECT user_id FROM login_challenges WHERE token_hash=? AND device_id=? AND expires_at>?').get(hash(token), req.deviceId, now()) as { user_id: number } | undefined;
  if (!row) throw unauthorized(txt.enhance.challengeExpired);
  return row.user_id;
}
