import { EV, PREMIUM_UPLOAD_FACTOR } from '@timba/shared';
import { db, now } from './db.js';
import { toAll } from './realtime.js';
import { type UserRow, getUserRow, isPremium, userDTO } from './serialize.js';
import { getSettings } from './settings.js';

/**
 * ТимбаГрам Премиум: users.premium_until is the moment it ends. A month is bought like a top-up
 * (the user pays by the admin's link and asks for a check) or given by the admin.
 */

const DAY = 86400_000;

/** Add `days` to the premium; an expired one starts over from now. Returns the new end. */
export function extendPremium(userId: number, days: number): number {
  const u = getUserRow(userId);
  const from = u?.premium_until && u.premium_until > now() ? u.premium_until : now();
  const until = from + days * DAY;
  db.prepare('UPDATE users SET premium_until = ? WHERE id = ?').run(until, userId);
  return until;
}

export function removePremium(userId: number) {
  db.prepare('UPDATE users SET premium_until = NULL WHERE id = ?').run(userId);
}

/** Everybody sees the badge appear or go away. */
export function announcePremium(userId: number) {
  const u = getUserRow(userId);
  if (u) toAll(EV.userUpdate, userDTO(u));
}

export const premiumPending = (userId: number) =>
  !!db.prepare(`SELECT 1 FROM bank_topups WHERE user_id = ? AND kind = 'premium' AND status = 'pending'`).get(userId);

/** The biggest file this user may upload, MB. */
export function uploadLimitMb(u: UserRow): number {
  const base = getSettings().maxUploadMb;
  return isPremium(u) ? base * PREMIUM_UPLOAD_FACTOR : base;
}
