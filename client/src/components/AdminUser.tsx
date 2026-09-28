import type { AdminUserDetail, AdminUserDTO, ChatDTO } from '@timba/shared';
import { Ban, Banknote, KeyRound, LogIn, LogOut, MessageCircle, MessagesSquare, Monitor, ShieldCheck, Trash2, UserCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { del, get, post } from '../lib/api';
import { fullName, userAgentLabel } from '../lib/format';
import { impersonate, toast, toastError, ui, upsertChat } from '../store';
import { BankAccountModal } from './AdminBank';
import { PremiumBadge, PremiumStar } from './Premium';
import { Avatar, Confirm, Modal, Spinner } from './ui';
import { t } from '../strings';

const dateTime = (ts: number) => new Date(ts).toLocaleString(t.locale, { dateStyle: 'short', timeStyle: 'short' });

type Dialog = 'ban' | 'delete' | 'logout' | 'impersonate' | 'password' | 'bank' | null;

/** Everything the global admin can do with one account: from the admin panel or right from the user's profile. */
export function AdminUserModal({ userId, onClose, onChanged }: { userId: number; onClose: () => void; onChanged?: () => void }) {
  const [u, setU] = useState<AdminUserDetail | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const navigate = useNavigate();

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
                {fullName(u)}
                <PremiumBadge user={u} size={20} />
              </h3>
              <div className="muted-text">
                @{u.username} · {t.admin.userId(u.id)}
              </div>
              {u.isBanned ? (
                <span className="admin-badge danger">{t.admin.bannedLabel(u.banReason)}</span>
              ) : u.isAdmin ? (
                <span className="admin-badge">
                  <ShieldCheck size={13} /> {t.admin.thisIsAdmin}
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
            <span>
              {t.admin.lastSeenReal}:{' '}
              <b>{u.online ? t.format.online : u.realLastSeenAt ? dateTime(u.realLastSeenAt) : t.admin.never}</b>
            </span>
          </div>

          {!u.bot && <PremiumAdmin user={u} onChanged={changed} />}

          <div className="admin-action-grid">
            <button onClick={write}>
              <MessageCircle size={20} />
              <span>{t.admin.write}</span>
            </button>
            <button
              onClick={() => {
                onClose();
                ui.openAdmin({ tab: 'chats', userId: u.id, username: u.username });
              }}
            >
              <MessagesSquare size={20} />
              <span>{t.admin.openChats}</span>
            </button>
            {!u.bot && (
              <button onClick={() => setDialog('bank')}>
                <Banknote size={20} />
                <span>{t.bank.title}</span>
              </button>
            )}
            {!u.isAdmin && (
              <>
                <button onClick={() => setDialog('impersonate')}>
                  <LogIn size={20} />
                  <span>{t.admin.impersonate}</span>
                </button>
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
              {!u.isAdmin && (
                <button className="btn text small danger" onClick={() => void endSession(s.id)}>
                  {t.settings.endSession}
                </button>
              )}
            </div>
          ))}
        </>
      )}

      {u && dialog === 'bank' && <BankAccountModal userId={u.id} onClose={() => setDialog(null)} />}
      {u && dialog === 'ban' && <BanModal user={u} onClose={() => setDialog(null)} onDone={changed} />}
      {u && dialog === 'password' && <PasswordModal user={u} onClose={() => setDialog(null)} />}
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
                await post(`/api/admin/users/${user.id}/ban`, { reason });
                toast(t.admin.banned(user.username));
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

/** ТимбаГрам Премиум of the user: give, extend by N days or take away. */
function PremiumAdmin({ user, onChanged }: { user: AdminUserDetail; onChanged: () => void }) {
  const [days, setDays] = useState('30');
  const [notify, setNotify] = useState(true);
  const [busy, setBusy] = useState(false);
  const active = !!user.premiumUntil && user.premiumUntil > Date.now();
  const date = (ts: number) => new Date(ts).toLocaleDateString(t.locale, { day: 'numeric', month: 'long', year: 'numeric' });

  async function send(action: 'give' | 'remove') {
    setBusy(true);
    try {
      const r = await post<{ premiumUntil: number | null }>(`/api/admin/users/${user.id}/premium`, {
        action,
        days: Number(days) || 30,
        notify,
      });
      toast(r.premiumUntil ? t.premium.adminGiven(date(r.premiumUntil)) : t.premium.adminRemoved);
      onChanged();
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="admin-premium">
      <div className="admin-premium-head">
        <PremiumStar size={26} />
        <div>
          <b>{t.premium.adminTitle}</b>
          <small className="muted-text">{active ? t.premium.adminActive(date(user.premiumUntil!)) : t.premium.adminNone}</small>
        </div>
      </div>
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
      <label className="check-row">
        <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} /> {t.premium.adminNotify}
      </label>
      <div className="row gap">
        <button className="btn small primary" disabled={busy || !Number(days)} onClick={() => void send('give')}>
          {active ? t.premium.adminExtend : t.premium.adminGive}
        </button>
        {active && (
          <button className="btn small danger-outline" disabled={busy} onClick={() => void send('remove')}>
            {t.premium.adminRemove}
          </button>
        )}
      </div>
    </div>
  );
}
