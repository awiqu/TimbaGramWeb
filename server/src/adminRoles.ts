import {
  ADMIN_PERMISSION_KEYS,
  ALL_ADMIN_PERMISSIONS,
  NO_ADMIN_PERMISSIONS,
  isBotUsername,
  type AdminPermissionKey,
  type AdminPermissions,
  type SiteAdminDTO,
} from '@timba/shared';
import { db, now } from './db.js';
import { badRequest, forbidden, notFound } from './errors.js';
import type { UserRow } from './serialize.js';

interface SiteAdminRow {
  user_id: number;
  is_owner: number;
  title: string;
  permissions: string;
  granted_by: number | null;
  created_at: number;
  updated_at: number;
}

export interface AdminRecord {
  userId: number;
  isOwner: boolean;
  title: string;
  permissions: AdminPermissions;
  grantedBy: number | null;
  createdAt: number;
  updatedAt: number;
}

export function parseAdminPermissions(raw: string | null | undefined, isOwner = false): AdminPermissions {
  if (isOwner) return { ...ALL_ADMIN_PERMISSIONS };
  let parsed: Record<string, unknown> = {};
  if (raw) {
    try {
      parsed = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      parsed = {};
    }
  }
  const out: AdminPermissions = { ...NO_ADMIN_PERMISSIONS };
  for (const key of ADMIN_PERMISSION_KEYS) {
    out[key] = Boolean(parsed[key]);
  }
  return out;
}

export function hasAnyEnabledPermission(perms: AdminPermissions): boolean {
  return ADMIN_PERMISSION_KEYS.some((k) => perms[k]);
}

export function getAdminRecord(userId: number): AdminRecord | null {
  const row = db.prepare('SELECT * FROM site_admins WHERE user_id = ?').get(userId) as SiteAdminRow | undefined;
  if (!row) return null;
  const isOwner = Boolean(row.is_owner);
  const permissions = parseAdminPermissions(row.permissions, isOwner);
  return {
    userId: row.user_id,
    isOwner,
    title: row.title || '',
    permissions,
    grantedBy: row.granted_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function isSuperAdmin(u: Pick<UserRow, 'id'> | null | undefined): boolean {
  if (!u) return false;
  return Boolean(getAdminRecord(u.id)?.isOwner);
}

export function isAdmin(u: Pick<UserRow, 'id'> | null | undefined): boolean {
  if (!u) return false;
  const rec = getAdminRecord(u.id);
  if (!rec) return false;
  return rec.isOwner || hasAnyEnabledPermission(rec.permissions);
}

export function adminPermissionsOf(u: Pick<UserRow, 'id'> | null | undefined): AdminPermissions | null {
  if (!u) return null;
  const rec = getAdminRecord(u.id);
  if (!rec) return null;
  if (rec.isOwner) return { ...ALL_ADMIN_PERMISSIONS };
  if (!hasAnyEnabledPermission(rec.permissions)) return null;
  return rec.permissions;
}

export function hasAdminPerm(u: Pick<UserRow, 'id'> | null | undefined, perm: AdminPermissionKey): boolean {
  const perms = adminPermissionsOf(u);
  return Boolean(perms?.[perm]);
}

export function ensureInitialSuperAdmin(adminUserId: number): void {
  const hasOwner = db.prepare('SELECT 1 FROM site_admins WHERE is_owner = 1 LIMIT 1').get();
  if (hasOwner) return;
  const t = now();
  db.prepare(
    `INSERT INTO site_admins (user_id, is_owner, title, permissions, created_at, updated_at)
     VALUES (?, 1, '', ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET is_owner = 1, permissions = excluded.permissions, updated_at = excluded.updated_at`,
  ).run(adminUserId, JSON.stringify(ALL_ADMIN_PERMISSIONS), t, t);
}

export function getSuperAdminUser(): UserRow | undefined {
  return db
    .prepare('SELECT u.* FROM users u JOIN site_admins a ON a.user_id = u.id WHERE a.is_owner = 1 LIMIT 1')
    .get() as UserRow | undefined;
}

export function getAllAdminIds(): number[] {
  const rows = db.prepare('SELECT * FROM site_admins').all() as SiteAdminRow[];
  const out: number[] = [];
  for (const r of rows) {
    const isOwner = Boolean(r.is_owner);
    const perms = parseAdminPermissions(r.permissions, isOwner);
    if (isOwner || hasAnyEnabledPermission(perms)) out.push(r.user_id);
  }
  return out;
}

export function getAdminIdsWithPerm(perm: AdminPermissionKey): number[] {
  const rows = db.prepare('SELECT * FROM site_admins').all() as SiteAdminRow[];
  const out: number[] = [];
  for (const r of rows) {
    const isOwner = Boolean(r.is_owner);
    if (isOwner) {
      out.push(r.user_id);
      continue;
    }
    const perms = parseAdminPermissions(r.permissions, false);
    if (perms[perm]) out.push(r.user_id);
  }
  return out;
}

/**
 * Whether `actor` may perform destructive/account actions (ban, delete, password, email, sessions, impersonate) on `target`.
 * - Nobody can touch the primary owner (`isSuperAdmin`).
 * - Nobody can touch themselves through moderation endpoints.
 * - Only the primary owner may moderate/impersonate another administrator.
 */
export function canModerateUser(actor: Pick<UserRow, 'id'>, target: Pick<UserRow, 'id'>): boolean {
  if (actor.id === target.id) return false;
  if (isSuperAdmin(target)) return false;
  if (isAdmin(target) && !isSuperAdmin(actor)) return false;
  return true;
}

export function assertCanManageAdminRole(actor: UserRow, target: UserRow, nextPerms?: AdminPermissions): void {
  if (!hasAdminPerm(actor, 'manageAdmins')) {
    throw forbidden('У вас нет права управлять администраторами');
  }
  if (target.is_bot || isBotUsername(target.username)) {
    throw badRequest('Боту нельзя выдать права администратора сайта');
  }
  if (target.is_banned) {
    throw badRequest('Сначала разблокируйте пользователя, прежде чем выдавать права администратора');
  }
  if (isSuperAdmin(target)) {
    throw forbidden('Права главного администратора нельзя изменить или снять');
  }
  if (actor.id === target.id) {
    throw forbidden('Нельзя изменять собственные права администратора');
  }
  if (!isSuperAdmin(actor)) {
    const existing = getAdminRecord(target.id);
    if (existing?.permissions.manageAdmins) {
      throw forbidden('Только главный администратор может изменять права другого управляющего админами');
    }
    if (nextPerms) {
      const actorPerms = adminPermissionsOf(actor) ?? NO_ADMIN_PERMISSIONS;
      for (const key of ADMIN_PERMISSION_KEYS) {
        if (nextPerms[key] && !actorPerms[key]) {
          throw forbidden('Нельзя выдать право, которого нет у вас самих');
        }
      }
    }
  }
}

export function listSiteAdminRows(): SiteAdminRow[] {
  return db.prepare('SELECT * FROM site_admins ORDER BY is_owner DESC, created_at ASC').all() as SiteAdminRow[];
}

export function saveSiteAdmin(
  actor: UserRow,
  target: UserRow,
  opts: { title?: string; permissions: AdminPermissions },
): AdminRecord {
  assertCanManageAdminRole(actor, target, opts.permissions);
  if (!hasAnyEnabledPermission(opts.permissions)) {
    throw badRequest('Включите хотя бы одно право (или снимите статус администратора)');
  }
  const t = now();
  const title = (opts.title ?? '').trim().slice(0, 48);
  const permsJson = JSON.stringify(opts.permissions);
  db.prepare(
    `INSERT INTO site_admins (user_id, is_owner, title, permissions, granted_by, created_at, updated_at)
     VALUES (?, 0, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       title = excluded.title,
       permissions = excluded.permissions,
       updated_at = excluded.updated_at`,
  ).run(target.id, title, permsJson, actor.id, t, t);
  return getAdminRecord(target.id)!;
}

export function patchSiteAdmin(
  actor: UserRow,
  target: UserRow,
  patch: { title?: string; permissions?: Partial<AdminPermissions> },
): AdminRecord {
  const existing = getAdminRecord(target.id);
  if (!existing) throw notFound('Пользователь не является администратором');

  // Primary owner may edit their own internal title note
  if (existing.isOwner && actor.id === target.id) {
    if (patch.permissions) {
      throw forbidden('У главного администратора всегда включены все права');
    }
    const nextTitle = (patch.title ?? existing.title).trim().slice(0, 48);
    db.prepare('UPDATE site_admins SET title = ?, updated_at = ? WHERE user_id = ?').run(nextTitle, now(), target.id);
    return getAdminRecord(target.id)!;
  }

  const mergedPerms: AdminPermissions = { ...existing.permissions };
  if (patch.permissions) {
    for (const key of ADMIN_PERMISSION_KEYS) {
      if (patch.permissions[key] !== undefined) {
        mergedPerms[key] = Boolean(patch.permissions[key]);
      }
    }
  }
  assertCanManageAdminRole(actor, target, mergedPerms);
  if (!hasAnyEnabledPermission(mergedPerms)) {
    throw badRequest('Включите хотя бы одно право или используйте кнопку снятия прав');
  }
  const nextTitle = patch.title !== undefined ? patch.title.trim().slice(0, 48) : existing.title;
  db.prepare('UPDATE site_admins SET title = ?, permissions = ?, updated_at = ? WHERE user_id = ?').run(
    nextTitle,
    JSON.stringify(mergedPerms),
    now(),
    target.id,
  );
  return getAdminRecord(target.id)!;
}

export function deleteSiteAdmin(actor: UserRow, target: UserRow): void {
  const existing = getAdminRecord(target.id);
  if (!existing) throw notFound('Пользователь не является администратором');
  assertCanManageAdminRole(actor, target);
  db.prepare('DELETE FROM site_admins WHERE user_id = ?').run(target.id);
}

/**
 * Transfers primary super-admin ownership from `currentOwner` to `target`.
 * `currentOwner` stays a regular administrator with all permissions enabled (`keep_admin`).
 */
export function transferSiteOwnership(currentOwner: UserRow, target: UserRow): void {
  if (!isSuperAdmin(currentOwner)) {
    throw forbidden('Передать главные права может только текущий главный администратор');
  }
  if (currentOwner.id === target.id) {
    throw badRequest('Вы уже являетесь главным администратором');
  }
  if (target.is_bot || isBotUsername(target.username)) {
    throw badRequest('Нельзя передать главные права боту');
  }
  if (target.is_banned) {
    throw badRequest('Нельзя передать главные права заблокированному пользователю');
  }

  const t = now();
  const fullPerms = JSON.stringify(ALL_ADMIN_PERMISSIONS);
  const currentRec = getAdminRecord(currentOwner.id);

  db.transaction(() => {
    db.prepare('UPDATE site_admins SET is_owner = 0, permissions = ?, updated_at = ? WHERE is_owner = 1').run(
      fullPerms,
      t,
    );
    if (!currentRec) {
      db.prepare(
        `INSERT INTO site_admins (user_id, is_owner, title, permissions, created_at, updated_at)
         VALUES (?, 0, '', ?, ?, ?)`,
      ).run(currentOwner.id, fullPerms, t, t);
    }
    db.prepare(
      `INSERT INTO site_admins (user_id, is_owner, title, permissions, granted_by, created_at, updated_at)
       VALUES (?, 1, '', ?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         is_owner = 1,
         permissions = excluded.permissions,
         granted_by = excluded.granted_by,
         updated_at = excluded.updated_at`,
    ).run(target.id, fullPerms, currentOwner.id, t, t);
  })();
}

export function toSiteAdminDTO(
  row: SiteAdminRow,
  userMap: Map<number, UserRow>,
  toPublicUser: (u: UserRow) => SiteAdminDTO['user'],
): SiteAdminDTO | null {
  const u = userMap.get(row.user_id);
  if (!u) return null;
  const isOwner = Boolean(row.is_owner);
  const permissions = parseAdminPermissions(row.permissions, isOwner);
  if (!isOwner && !hasAnyEnabledPermission(permissions)) return null;
  const granter = row.granted_by ? userMap.get(row.granted_by) ?? null : null;
  return {
    user: toPublicUser(u),
    email: u.email ?? null,
    isOwner,
    title: row.title || '',
    permissions,
    grantedBy: granter ? toPublicUser(granter) : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
