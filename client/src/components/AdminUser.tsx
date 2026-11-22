import type { AdminDeviceDTO, AdminUserDetail, AdminUserDTO, BannedDeviceDTO, ChatDTO } from '@timba/shared';
import { hasAdminPermission, isPremiumForever } from '@timba/shared';
import {
  Ban,
  Banknote,
  Crown,
  Gamepad2,
  Gift,
  KeyRound,
  LogIn,
  LogOut,
  Mail,
  MessageCircle,
  MessagesSquare,
  Monitor,
  ShieldCheck,
  Smartphone,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { del, get, post } from '../lib/api';
import { fullName, userAgentLabel } from '../lib/format';
import { impersonate, toast, toastError, ui, upsertChat, useStore } from '../store';
import { BankAccountModal } from './AdminBank';
import { AdminProfile } from './AdminProfile';
import { AdminRoleEditorModal } from './AdminRoles';
import { AdminGiftInventory } from './gifts/AdminGiftInventory';
import { ProfileTags } from './Awards';
import { PremiumStar } from './Premium';
import { UserName } from './UserName';
import { Avatar, Confirm, Modal, Spinner, Toggle } from './ui';
import { t } from '../strings';

const dateTime = (ts: number) => new Date(ts).toLocaleString(t.locale, { dateStyle: 'short', timeStyle: 'short' });

type Dialog = 'ban' | 'delete' | 'logout' | 'impersonate' | 'password' | 'email' | 'bank' | 'role' | 'gifts' | null;

/** Everything an administrator can do with one account (gated by the caller's granular permissions). */
export function AdminUserModal({ userId, onClose, onChanged }: { userId: number; onClose: () => void; onChanged?: () => void }) {
  const me = useStore((s) => s.me);
  const [u, setU] = useState<AdminUserDetail | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [banDevice, setBanDevice] = useState<AdminDeviceDTO | null>(null);
  const navigate = useNavigate();

  const canUsers = hasAdminPermission(me, 'users');
  const canImpersonate = hasAdminPermission(me, 'impersonate');
  const canChats = hasAdminPermission(me, 'chats');
  const canBadges = hasAdminPermission(me, 'badges');
  const canBank = hasAdminPermission(me, 'bank');
  const canGames = hasAdminPermission(me, 'games');
  const canManageAdmins = hasAdminPermission(me, 'manageAdmins');
  const canPremium = canUsers || canBank;

  const canModerateTarget = Boolean(
    me &&
      u &&
      u.id !== me.id &&
      !u.isSuperAdmin &&
      (!u.isAdmin || me.isSuperAdmin),
  );
  const canManageGifts = hasAdminPermission(me, 'gifts') && !u?.isBot && (u?.id === me?.id || canModerateTarget);
  const canEditAdminRole = Boolean(
    me &&
      u &&
      canManageAdmins &&
      u.id !== me.id &&
      !u.isSuperAdmin &&
      !u.isBot &&
      (me.isSuperAdmin || !u.adminPermissions?.manageAdmins),
  );

  const load = () =>
    get<AdminUserDetail>(`/api/admin/users/${userId}`)
      .then(setU)
      .catch((e) => {
        toastError(e);
        onClose();
      });
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  const changed = () => {
    void load();
    onChanged?.();
  };

  async function write() {
    try {
      const c = await post<ChatDTO>('/api/chats/private', { userId });
      upsertChat(c);
      onClose();
      ui.setAdminOpen(false);
      navigate(`/c/${c.id}`);
    } catch (e) {
      toastError(e);
    }
  }

  async function unban() {
    if (!u) return;
    try {
      await post(`/api/admin/users/${u.id}/unban`);
      toast(t.admin.unbanned(u.username));
      changed();
    } catch (e) {
      toastError(e);
    }
  }

  async function unbanDevice(id: string) {
    try {
      await post(`/api/admin/devices/${id}/unban`);
      toast(t.admin.deviceUnbannedDone);
      void load();
    } catch (e) {
      toastError(e);
    }
  }

  async function endSession(id: string) {
    try {
      await del(`/api/admin/users/${userId}/sessions/${id}`);
      toast(t.admin.sessionEnded);
      void load();
    } catch (e) {
      toastError(e);
    }
  }

  return (
    <Modal title={t.admin.manage} onClose={onClose} className="admin-user-modal">
      {!u ? (
        <Spinner />
      ) : (
        <>
          <div className="admin-user-hero">
            <Avatar id={u.id} name={fullName(u)} fileId={u.avatarFileId} size={80} online={u.online} />
            <div className="admin-user-title">
              <h3>
                <UserName user={u} size="0.9em" />
              </h3>
              {u.tags.length > 0 && (
                <div style={{ marginBottom: 4 }}>
                  <ProfileTags tags={u.tags} align="start" />
                </div>
              )}
              <div className="muted-text">
                @{u.username} · {t.admin.userId(u.id)}
              </div>
              {u.isBanned ? (
                <span className="admin-badge danger">{t.admin.bannedLabel(u.banReason)}</span>
              ) : u.isSuperAdmin ? (
                <span className="admin-badge">
                  <Crown size={13} /> Главный администратор
                </span>
              ) : u.isAdmin ? (
                <span className="admin-badge">
                  <ShieldCheck size={13} /> {u.adminTitle ? `Админ · ${u.adminTitle}` : t.admin.thisIsAdmin}
                </span>
              ) : u.online ? (
                <span className="admin-badge online">{t.format.online}</span>
              ) : null}
            </div>
          </div>

          <div className="admin-user-stats">
            <div>
              <b>{u.messageCount}</b>
              <span>{t.admin.userMessages}</span>
            </div>
            <div>
              <b>{u.chatCount}</b>
              <span>{t.admin.userChats}</span>
            </div>
            <div>
              <b>{u.ownedGroups}</b>
              <span>{t.admin.userOwned}</span>
            </div>
          </div>
          <div className="admin-user-facts">
            <span>
              {t.admin.registered}: <b>{dateTime(u.createdAt)}</b>
            </span>
            {canUsers && (
              <span>
                {t.admin.lastSeenReal}:{' '}
                <b>{u.online ? t.format.online : u.realLastSeenAt ? dateTime(u.realLastSeenAt) : t.admin.never}</b>
              </span>
            )}
            {(canUsers || hasAdminPermission(me, 'supergroup')) && (
              <span>
                Почта: <b>{u.email ?? 'не привязана'}</b>
              </span>
            )}
          </div>

          {canPremium && <PremiumAdmin user={u} onChanged={changed} />}
          {canBadges && <AdminProfile user={u} onChanged={changed} />}

          <div className="admin-action-grid">
            <button onClick={write}>
              <MessageCircle size={20} />
              <span>{t.admin.write}</span>
            </button>
            {canChats && (
              <button
                onClick={() => {
                  onClose();
                  ui.openAdmin({ tab: 'chats', userId: u.id, username: u.username });
                }}
              >
                <MessagesSquare size={20} />
                <span>{t.admin.openChats}</span>
              </button>
            )}
            {canGames && (
              <button
                onClick={() => {
                  onClose();
                  ui.openAdmin({ tab: 'games', userId: u.id, username: u.username });
                }}
              >
                <Gamepad2 size={20} />
                <span>{t.admin.tabGames}</span>
              </button>
            )}
            {canBank && (
              <button onClick={() => setDialog('bank')}>
                <Banknote size={20} />
                <span>{t.bank.title}</span>
              </button>
            )}
            {canManageGifts && (
              <button onClick={() => setDialog('gifts')}>
                <Gift size={20} />
                <span>{t.gifts.title}</span>
              </button>
            )}
            {canEditAdminRole && !u.isBanned && (
              <button onClick={() => setDialog('role')}>
                <ShieldCheck size={20} />
                <span>{u.isAdmin ? 'Права админа' : 'Сделать админом'}</span>
              </button>
            )}
            {canUsers && (u.id === me?.id || canModerateTarget) && (
              <button onClick={() => setDialog('email')}>
                <Mail size={20} />
                <span>Почта</span>
              </button>
            )}
            {canImpersonate && canModerateTarget && (
              <button onClick={() => setDialog('impersonate')}>
                <LogIn size={20} />
                <span>{t.admin.impersonate}</span>
              </button>
            )}
            {canUsers && canModerateTarget && (
              <>
                <button onClick={() => setDialog('password')}>
                  <KeyRound size={20} />
                  <span>{t.admin.setPassword}</span>
                </button>
                <button onClick={() => setDialog('logout')} disabled={!u.sessions.length}>
                  <LogOut size={20} />
                  <span>{t.admin.endSessions}</span>
                </button>
                {u.isBanned ? (
                  <button onClick={unban}>
                    <UserCheck size={20} />
                    <span>{t.admin.unbanButton}</span>
                  </button>
                ) : (
                  <button className="danger" onClick={() => setDialog('ban')}>
                    <Ban size={20} />
                    <span>{t.admin.banButton}</span>
                  </button>
                )}
                <button className="danger" onClick={() => setDialog('delete')}>
                  <Trash2 size={20} />
                  <span>{t.admin.deleteAccount}</span>
                </button>
              </>
            )}
          </div>

          {canUsers && (
            <>
              <div className="settings-caption">
                {t.admin.sessions} · {u.sessions.length}
              </div>
              {!u.sessions.length && <div className="list-hint">{t.admin.noSessions}</div>}
              {u.sessions.map((s) => (
                <div key={s.id} className="session-row">
                  {s.impersonated ? <ShieldCheck size={24} /> : <Monitor size={24} />}
                  <div className="session-body">
                    <b>{s.impersonated ? t.admin.adminSession : userAgentLabel(s.userAgent)}</b>
                    <small>
                      {s.ip} · {dateTime(s.lastUsedAt)}
                    </small>
                  </div>
                  {canModerateTarget && (
                    <button className="btn text small danger" onClick={() => void endSession(s.id)}>
                      {t.settings.endSession}
                    </button>
                  )}
                </div>
              ))}

              <div className="settings-caption">
                {t.admin.devices} · {u.devices.length}
              </div>
              {!u.devices.length && <div className="list-hint">{t.admin.noDevices}</div>}
              {u.devices.map((d) => (
                <div key={d.id} className="session-row">
                  <Smartphone size={24} />
                  <div className="session-body">
                    <b>
                      {userAgentLabel(d.userAgent)}
                      {d.banned && <span className="admin-badge danger"> {t.admin.deviceBanned(d.banReason)}</span>}
                    </b>
                    <small>
                      {d.ip} · {dateTime(d.lastSeen)}
                    </small>
                    {d.otherUsers.length > 0 && <small>{t.admin.deviceAlso(d.otherUsers.map((o) => `@${o.username}`).join(', '))}</small>}
                  </div>
                  {canModerateTarget &&
                    (d.banned ? (
                      <button className="btn text small" onClick={() => void unbanDevice(d.id)}>
                        {t.admin.deviceUnban}
                      </button>
                    ) : (
                      <button className="btn text small danger" onClick={() => setBanDevice(d)}>
                        {t.admin.deviceBan}
                      </button>
                    ))}
                </div>
              ))}
              <small className="muted-text">{t.admin.deviceHint}</small>
            </>
          )}
        </>
      )}

      {u && banDevice && <DeviceBanModal userId={u.id} device={banDevice} onClose={() => setBanDevice(null)} onDone={changed} />}
      {u && dialog === 'bank' && <BankAccountModal userId={u.id} onClose={() => setDialog(null)} />}
      {u && me && dialog === 'gifts' && <AdminGiftInventory userId={u.id} username={u.username} viewer={me.id} close={() => setDialog(null)} />}
      {u && dialog === 'ban' && <BanModal user={u} onClose={() => setDialog(null)} onDone={changed} />}
      {u && dialog === 'password' && <PasswordModal user={u} onClose={() => setDialog(null)} />}
      {u && dialog === 'email' && <EmailModal user={u} onClose={() => setDialog(null)} onDone={changed} />}
      {u && dialog === 'role' && (
        <AdminRoleEditorModal
          target={{
            user: u,
            isExistingAdmin: u.isAdmin,
            isOwner: u.isSuperAdmin,
            initialTitle: u.adminTitle,
            initialPermissions: u.adminPermissions,
          }}
          onClose={() => setDialog(null)}
          onSaved={changed}
        />
      )}
      {u && dialog === 'impersonate' && (
        <Confirm
          title={t.admin.impersonateTitle}
          text={t.admin.impersonateText(u.username)}
          confirmLabel={t.admin.impersonateConfirm}
          onClose={() => setDialog(null)}
          onConfirm={() => void impersonate(u.id)}
        />
      )}
      {u && dialog === 'logout' && (
        <Confirm
          title={t.admin.endSessionsTitle}
          text={t.admin.endSessionsText(u.username)}
          confirmLabel={t.admin.endSessionsConfirm}
          danger
          onClose={() => setDialog(null)}
          onConfirm={() =>
            post(`/api/admin/users/${u.id}/logout`)
              .then(() => {
                toast(t.admin.sessionsEnded);
                void load();
              })
              .catch(toastError)
          }
        />
      )}
      {u && dialog === 'delete' && (
        <Confirm
          title={t.admin.deleteTitle(u.username)}
          text={t.admin.deleteText}
          checkbox={t.admin.deleteWipe}
          confirmLabel={t.admin.deleteConfirm}
          danger
          onClose={() => setDialog(null)}
          onConfirm={(wipeMessages) =>
            post(`/api/admin/users/${u.id}/delete`, { wipeMessages })
              .then(() => {
                toast(t.admin.deleted(u.username));
                onChanged?.();
                onClose();
              })
              .catch(toastError)
          }
        />
      )}
    </Modal>
  );
}

export function BanModal({ user, onClose, onDone }: { user: AdminUserDTO; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const [devices, setDevices] = useState(false);
  return (
    <Modal
      title={t.admin.banTitle(user.username)}
      onClose={onClose}
      footer={
        <>
          <button className="btn text" onClick={onClose}>
            {t.common.cancel}
          </button>
          <button
            className="btn text danger"
            onClick={async () => {
              try {
                const r = await post<{ devices: number }>(`/api/admin/users/${user.id}/ban`, { reason, devices });
                toast(t.admin.banned(user.username) + (r.devices ? `. ${t.admin.devicesBanned(r.devices)}` : ''));
                onClose();
                onDone();
              } catch (e) {
                toastError(e);
              }
            }}
          >
            {t.admin.banConfirm}
          </button>
        </>
      }
    >
      <p className="muted-text">{t.admin.banText}</p>
      <label className="field">
        <span>{t.admin.banReason}</span>
        <input autoFocus value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} />
      </label>
      <div className="settings-row">
        <div>
          <div>{t.admin.banDevices}</div>
          <small className="muted-text">{t.admin.banDevicesHint}</small>
        </div>
        <Toggle checked={devices} onChange={setDevices} />
      </div>
    </Modal>
  );
}

function DeviceBanModal({ userId, device, onClose, onDone }: { userId: number; device: AdminDeviceDTO; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  return (
    <Modal
      title={t.admin.deviceBanTitle}
      onClose={onClose}
      footer={
        <>
          <button className="btn text" onClick={onClose}>
            {t.common.cancel}
          </button>
          <button
            className="btn text danger"
            onClick={async () => {
              try {
                await post(`/api/admin/devices/${device.id}/ban?userId=${userId}`, { reason });
                toast(t.admin.deviceBannedDone);
                onClose();
                onDone();
              } catch (e) {
                toastError(e);
              }
            }}
          >
            {t.admin.deviceBanConfirm}
          </button>
        </>
      }
    >
      <p className="muted-text">{t.admin.deviceBanText}</p>
      <label className="field">
        <span>{t.admin.banReason}</span>
        <input autoFocus value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} />
      </label>
    </Modal>
  );
}

/** Every banned device, also those whose account is gone; the ban can be lifted here. */
export function BannedDevicesModal({ onClose }: { onClose: () => void }) {
  const [list, setList] = useState<BannedDeviceDTO[] | null>(null);
  const load = () => get<BannedDeviceDTO[]>('/api/admin/devices/banned').then(setList).catch(toastError);
  useEffect(() => {
    void load();
  }, []);
  return (
    <Modal title={t.admin.bannedDevices} onClose={onClose}>
      {!list && <Spinner />}
      {list && !list.length && <div className="list-hint">{t.admin.noBannedDevices}</div>}
      {list?.map((d) => (
        <div key={d.id} className="session-row">
          <Smartphone size={24} />
          <div className="session-body">
            <b>{d.reason || d.id.slice(0, 8)}</b>
            <small>
              {t.admin.bannedDeviceVia(d.username)} · {dateTime(d.bannedAt)}
            </small>
          </div>
          <button
            className="btn text small"
            onClick={async () => {
              try {
                await post(`/api/admin/devices/${d.id}/unban`);
                toast(t.admin.deviceUnbannedDone);
                void load();
              } catch (e) {
                toastError(e);
              }
            }}
          >
            {t.admin.deviceUnban}
          </button>
        </div>
      ))}
    </Modal>
  );
}

function PasswordModal({ user, onClose }: { user: AdminUserDTO; onClose: () => void }) {
  const [password, setPassword] = useState('');
  return (
    <Modal
      title={t.admin.setPassword}
      onClose={onClose}
      footer={
        <>
          <button className="btn text" onClick={onClose}>
            {t.common.cancel}
          </button>
          <button
            className="btn text"
            disabled={password.length < 6}
            onClick={async () => {
              try {
                await post(`/api/admin/users/${user.id}/password`, { password });
                toast(t.admin.passwordChanged);
                onClose();
              } catch (e) {
                toastError(e);
              }
            }}
          >
            {t.common.save}
          </button>
        </>
      }
    >
      <p className="muted-text">{t.admin.passwordHint}</p>
      <label className="field">
        <span>{t.admin.newPassword}</span>
        <input autoFocus type="text" value={password} onChange={(e) => setPassword(e.target.value)} maxLength={128} />
      </label>
    </Modal>
  );
}

function EmailModal({ user, onClose, onDone }: { user: AdminUserDTO; onClose: () => void; onDone: () => void }) {
  const [email, setEmail] = useState(user.email ?? '');
  return (
    <Modal
      title="Электронная почта пользователя"
      onClose={onClose}
      footer={
        <>
          <button className="btn text" onClick={onClose}>
            {t.common.cancel}
          </button>
          <button
            className="btn text"
            onClick={async () => {
              try {
                await post(`/api/admin/users/${user.id}/email`, { email: email.trim().toLowerCase() });
                toast(email.trim() ? 'Почта сохранена' : 'Почта отвязана');
                onDone();
                onClose();
              } catch (e) {
                toastError(e);
              }
            }}
          >
            {t.common.save}
          </button>
        </>
      }
    >
      <p className="muted-text">
        Администратор может задать, изменить или отвязать почту аккаунта напрямую без подтверждения кодом. Оставьте поле пустым, чтобы отвязать почту (при следующем входе приложение попросит пользователя привязать новую).
      </p>
      <label className="field">
        <span>Адрес электронной почты</span>
        <input
          autoFocus
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value.replace(/\s/g, ''))}
          placeholder="user@example.ru"
          maxLength={254}
        />
      </label>
    </Modal>
  );
}

type PremiumMode = 'add' | 'date' | 'cut' | 'forever';

/** "YYYY-MM-DD" of a moment in local time, for <input type="date"> */
const dayValue = (ts: number) => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** TimbaGram Premium of the user: add days, end on an exact date, cut by N days, endless, or take away. */
function PremiumAdmin({ user, onChanged }: { user: AdminUserDetail; onChanged: () => void }) {
  const active = !!user.premiumUntil && user.premiumUntil > Date.now();
  const forever = active && isPremiumForever(user.premiumUntil);
  const [mode, setMode] = useState<PremiumMode>('add');
  const [days, setDays] = useState('30');
  const [cutDays, setCutDays] = useState('7');
  const [day, setDay] = useState(() => dayValue(active && !forever ? user.premiumUntil! : Date.now() + 30 * 86400_000));
  const [notify, setNotify] = useState(true);
  const [busy, setBusy] = useState(false);
  const date = (ts: number) => new Date(ts).toLocaleDateString(t.locale, { day: 'numeric', month: 'long', year: 'numeric' });
  // the end of the chosen day
  const dayEnd = () => {
    const [y, m, d] = day.split('-').map(Number);
    return new Date(y!, m! - 1, d!, 23, 59, 59).getTime();
  };

  async function send(action: 'give' | 'forever' | 'until' | 'cut' | 'remove') {
    setBusy(true);
    try {
      const r = await post<{ premiumUntil: number | null }>(`/api/admin/users/${user.id}/premium`, {
        action,
        days: action === 'cut' ? Number(cutDays) || 1 : Number(days) || 30,
        until: action === 'until' ? dayEnd() : undefined,
        notify,
      });
      toast(
        !r.premiumUntil ? t.premium.adminRemoved : isPremiumForever(r.premiumUntil) ? t.premium.adminGivenForever : t.premium.adminGiven(date(r.premiumUntil)),
      );
      onChanged();
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  }

  const modes: [PremiumMode, string][] = [
    ['add', active ? t.premium.adminExtend : t.premium.adminModeAdd],
    ['date', t.premium.adminModeDate],
    ...(active ? ([['cut', t.premium.adminModeCut]] as [PremiumMode, string][]) : []),
    ['forever', t.premium.adminModeForever],
  ];
  const shown = modes.some(([m]) => m === mode) ? mode : 'add';

  return (
    <div className="admin-premium">
      <div className="admin-premium-head">
        <PremiumStar size={26} />
        <div>
          <b>{t.premium.adminTitle}</b>
          <small className="muted-text">
            {!active ? t.premium.adminNone : forever ? t.premium.adminActiveForever : t.premium.adminActive(date(user.premiumUntil!))}
          </small>
        </div>
      </div>
      <div className="pill-row admin-premium-modes">
        {modes.map(([m, label]) => (
          <button key={m} className={`pill${shown === m ? ' on' : ''}`} onClick={() => setMode(m)}>
            {label}
          </button>
        ))}
      </div>

      {shown === 'add' && (
        <>
          <div className="admin-premium-row">
            <label className="field">
              <span>{t.premium.adminDays}</span>
              <input value={days} inputMode="numeric" onChange={(e) => setDays(e.target.value.replace(/\D/g, '').slice(0, 4))} />
            </label>
            <div className="pill-row">
              {[7, 30, 90, 365].map((d) => (
                <button key={d} className={`pill${Number(days) === d ? ' on' : ''}`} onClick={() => setDays(String(d))}>
                  {d}
                </button>
              ))}
            </div>
          </div>
          <button className="btn small primary" disabled={busy || !Number(days)} onClick={() => void send('give')}>
            {active ? t.premium.adminExtend : t.premium.adminGive}
          </button>
        </>
      )}

      {shown === 'date' && (
        <>
          <label className="field">
            <span>{t.premium.adminEndDate}</span>
            <input type="date" value={day} min={dayValue(Date.now())} onChange={(e) => setDay(e.target.value)} />
          </label>
          <small className="muted-text">{t.premium.adminDateHint}</small>
          <button className="btn small primary" disabled={busy || !day} onClick={() => void send('until')}>
            {t.premium.adminSetDate}
          </button>
        </>
      )}

      {shown === 'cut' &&
        (forever ? (
          <small className="muted-text">{t.premium.adminCutForever}</small>
        ) : (
          <>
            <div className="admin-premium-row">
              <label className="field">
                <span>{t.premium.adminCutDays}</span>
                <input value={cutDays} inputMode="numeric" onChange={(e) => setCutDays(e.target.value.replace(/\D/g, '').slice(0, 4))} />
              </label>
              <div className="pill-row">
                {[1, 7, 14, 30].map((d) => (
                  <button key={d} className={`pill${Number(cutDays) === d ? ' on' : ''}`} onClick={() => setCutDays(String(d))}>
                    {d}
                  </button>
                ))}
              </div>
            </div>
            <small className="muted-text">{t.premium.adminCutHint}</small>
            <button className="btn small danger-outline" disabled={busy || !Number(cutDays)} onClick={() => void send('cut')}>
              {t.premium.adminCut}
            </button>
          </>
        ))}

      {shown === 'forever' && (
        <>
          <small className="muted-text">{t.premium.adminForeverHint}</small>
          <button className="btn small primary" disabled={busy || forever} onClick={() => void send('forever')}>
            {t.premium.adminGiveForever}
          </button>
        </>
      )}

      <label className="check-row">
        <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} /> {t.premium.adminNotify}
      </label>
      {active && (
        <button className="btn small danger-outline" disabled={busy} onClick={() => void send('remove')}>
          {t.premium.adminRemove}
        </button>
      )}
    </div>
  );
}
