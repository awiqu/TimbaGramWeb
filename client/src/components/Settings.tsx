import type { MeDTO, Privacy, PrivacyValue, SessionDTO, UserDTO } from '@timba/shared';
import { APP_NAME, APP_VERSION } from '@timba/shared';
import {
  ArrowLeft,
  Banknote,
  Bell,
  LifeBuoy,
  FolderOpen,
  Lock,
  Camera,
  Info,
  LogOut,
  Monitor,
  Moon,
  Palette,
  ShieldAlert,
  Smartphone,
  Sun,
  User,
  Bookmark,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { ChatDTO } from '@timba/shared';
import { del, get, patch, post, put } from '../lib/api';
import { formatPhone, fullName, userAgentLabel } from '../lib/format';
import { pickAndUploadPhoto } from '../lib/pick';
import {
  currentSubscription,
  disablePush,
  enablePush,
  notificationPermission,
  playNotificationSound,
  pushSupported,
  secureUrl,
} from '../lib/push';
import { ACCENTS, WALLPAPERS, resolvedTheme } from '../lib/theme';
import { type SidebarView, logout, setBlocked, setMe, toast, toastError, ui, updatePrefs, upsertChat, useStore } from '../store';
import { FoldersSettings } from './Folders';
import { BankAi, BankHistoryView, BankHome, BankTransfer } from './PupsoBank';
import { SupportHome, SupportNew, SupportTicket } from './Support';
import { Avatar, Confirm, Spinner, Toggle } from './ui';
import { logoUrl } from '../lib/branding';
import { t } from '../strings';

export default function Settings() {
  const view = useStore((s) => s.sidebar);
  const ticketId = useStore((s) => s.supportTicketId);
  const parent: Partial<Record<string, SidebarView>> = {
    settings: 'chats',
    bankTransfer: 'pupsobank',
    bankAi: 'pupsobank',
    bankHistory: 'pupsobank',
    supportNew: 'support',
    supportTicket: 'support',
  };
  const back = () => ui.setSidebar(parent[view] ?? 'settings');
  const titles: Record<string, string> = {
    settings: t.settings.title,
    profile: t.settings.profile,
    appearance: t.settings.appearance,
    notifications: t.settings.notifications,
    folders: t.folders.title,
    privacy: t.privacy.title,
    sessions: t.settings.sessions,
    about: t.settings.about,
    pupsobank: t.bank.title,
    bankTransfer: t.bank.transferTitle,
    bankAi: t.bank.aiTitle,
    bankHistory: t.bank.history,
    support: t.support.button,
    supportNew: t.tickets.new,
    supportTicket: t.tickets.ticketTitle(ticketId ?? 0),
  };
  return (
    <>
      <div className="side-head">
        <button className="icon-btn" onClick={back}>
          <ArrowLeft size={22} />
        </button>
        <div className="side-title">{titles[view]}</div>
      </div>
      <div className={`side-body${view === 'bankAi' || view === 'supportTicket' ? ' flush' : ' scroll'}`}>
        {view === 'settings' && <SettingsHome />}
        {view === 'profile' && <ProfileEdit />}
        {view === 'appearance' && <Appearance />}
        {view === 'notifications' && <Notifications />}
        {view === 'folders' && <FoldersSettings />}
        {view === 'privacy' && <PrivacySettings />}
        {view === 'sessions' && <Sessions />}
        {view === 'about' && <About />}
        {view === 'pupsobank' && <BankHome />}
        {view === 'bankTransfer' && <BankTransfer />}
        {view === 'bankAi' && <BankAi />}
        {view === 'bankHistory' && <BankHistoryView />}
        {view === 'support' && <SupportHome />}
        {view === 'supportNew' && <SupportNew />}
        {view === 'supportTicket' && <SupportTicket />}
      </div>
    </>
  );
}

function SettingsHome() {
  const me = useStore((s) => s.me)!;
  const [confirmLogout, setConfirmLogout] = useState(false);
  const navigate = useNavigate();
  return (
    <>
      <div className="profile-hero">
        <Avatar id={me.id} name={fullName(me)} fileId={me.avatarFileId} size={100} />
        <h2>{fullName(me)}</h2>
        <div className="muted-text">@{me.username}</div>
      </div>
      <div className="menu-list">
        <button onClick={() => ui.setSidebar('profile')}>
          <User size={22} /> {t.settings.profile}
        </button>
        <button
          onClick={async () => {
            try {
              const c = await post<ChatDTO>('/api/chats/private', { userId: me.id });
              upsertChat(c);
              ui.setSidebar('chats');
              navigate(`/c/${c.id}`);
            } catch (e) {
              toastError(e);
            }
          }}
        >
          <Bookmark size={22} /> {t.common.savedMessages}
        </button>
        <button className="bank-row" onClick={() => ui.setSidebar('pupsobank')}>
          <Banknote size={22} /> {t.bank.title}
        </button>
        <button onClick={() => ui.setSidebar('appearance')}>
          <Palette size={22} /> {t.settings.appearance}
        </button>
        <button onClick={() => ui.setSidebar('notifications')}>
          <Bell size={22} /> {t.settings.notifications}
        </button>
        <button onClick={() => ui.setSidebar('privacy')}>
          <Lock size={22} /> {t.privacy.title}
        </button>
        <button onClick={() => ui.setSidebar('folders')}>
          <FolderOpen size={22} /> {t.folders.title}
        </button>
        <button onClick={() => ui.setSidebar('sessions')}>
          <Monitor size={22} /> {t.settings.sessions}
        </button>
        <button onClick={() => ui.setSidebar('support')}>
          <LifeBuoy size={22} /> {t.support.button}
        </button>
        <button onClick={() => ui.setSidebar('about')}>
          <Info size={22} /> {t.settings.about}
        </button>
        {me.isAdmin && (
          <button className="accent-row" onClick={() => ui.openAdmin()}>
            <ShieldAlert size={22} /> {t.settings.adminPanel}
          </button>
        )}
        <button className="danger" onClick={() => setConfirmLogout(true)}>
          <LogOut size={22} /> {t.settings.logout}
        </button>
      </div>
      {confirmLogout && (
        <Confirm
          title={t.settings.logoutTitle}
          text={t.settings.logoutText}
          confirmLabel={t.settings.logout}
          danger
          onClose={() => setConfirmLogout(false)}
          onConfirm={() => void logout()}
        />
      )}
    </>
  );
}

function ProfileEdit() {
  const me = useStore((s) => s.me)!;
  const [firstName, setFirstName] = useState(me.firstName);
  const [lastName, setLastName] = useState(me.lastName);
  const [username, setUsername] = useState(me.username);
  const [bio, setBio] = useState(me.bio);
  const [phone, setPhone] = useState(me.phone ? formatPhone(me.phone) : '');
  const [busy, setBusy] = useState(false);
  const [oldPass, setOldPass] = useState('');
  const [newPass, setNewPass] = useState('');

  const phoneDirty = phone.trim() !== (me.phone ? formatPhone(me.phone) : '');
  const dirty = firstName !== me.firstName || lastName !== me.lastName || username !== me.username || bio !== me.bio || phoneDirty;

  async function save(extra: Record<string, unknown> = {}) {
    setBusy(true);
    try {
      const updated = await patch<MeDTO>('/api/me', { firstName, lastName, username, bio, ...(phoneDirty ? { phone: phone.trim() } : {}), ...extra });
      setMe(updated);
      setPhone(updated.phone ? formatPhone(updated.phone) : '');
      toast(t.settings.profileSaved);
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="form-pad">
      <div className="avatar-edit">
        <button
          className="avatar-upload"
          onClick={async () => {
            try {
              const f = await pickAndUploadPhoto();
              if (f) await save({ avatarFileId: f.id });
            } catch (e) {
              toastError(e);
            }
          }}
        >
          <Avatar id={me.id} name={fullName(me)} fileId={me.avatarFileId} size={110} />
          <span className="avatar-upload-icon">
            <Camera size={28} />
          </span>
        </button>
        {me.avatarFileId && (
          <button className="btn text small" onClick={() => void save({ avatarFileId: null })}>
            {t.common.removePhoto}
          </button>
        )}
      </div>
      <label className="field">
        <span>{t.settings.firstName}</span>
        <input value={firstName} onChange={(e) => setFirstName(e.target.value)} maxLength={64} />
      </label>
      <label className="field">
        <span>{t.settings.lastName}</span>
        <input value={lastName} onChange={(e) => setLastName(e.target.value)} maxLength={64} />
      </label>
      <label className="field">
        <span>{t.settings.username}</span>
        <div className="input-prefix">
          <b>@</b>
          <input
            value={username}
            disabled={me.isAdmin}
            onChange={(e) => setUsername(e.target.value.replace(/^@/, '').replace(/\s/g, ''))}
          />
        </div>
      </label>
      <label className="field">
        <span>{t.settings.phone}</span>
        <input type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+7 900 000-00-00" maxLength={32} />
        {!me.phone && <small className="phone-hint warn">{t.settings.phoneMissing}</small>}
        <small className="muted-text">{t.settings.phoneHint}</small>
      </label>
      <label className="field">
        <span>{t.settings.bio}</span>
        <textarea value={bio} onChange={(e) => setBio(e.target.value)} maxLength={200} rows={3} placeholder={t.settings.bioPlaceholder} />
        <small className="muted-text">{200 - bio.length}</small>
      </label>
      <button className="btn primary block" disabled={!dirty || busy} onClick={() => void save()}>
        {t.common.save}
      </button>

      <div className="settings-caption top-gap">{t.settings.changePassword}</div>
      <label className="field">
        <span>{t.settings.currentPassword}</span>
        <input type="password" autoComplete="current-password" value={oldPass} onChange={(e) => setOldPass(e.target.value)} />
      </label>
      <label className="field">
        <span>{t.settings.newPassword}</span>
        <input type="password" autoComplete="new-password" value={newPass} onChange={(e) => setNewPass(e.target.value)} />
      </label>
      <button
        className="btn block"
        disabled={!oldPass || newPass.length < 6}
        onClick={async () => {
          try {
            await post('/api/me/password', { oldPassword: oldPass, newPassword: newPass });
            setOldPass('');
            setNewPass('');
            toast(t.settings.passwordChanged);
          } catch (e) {
            toastError(e);
          }
        }}
      >
        {t.settings.changePasswordButton}
      </button>
    </div>
  );
}

function Appearance() {
  const prefs = useStore((s) => s.prefs);
  const theme = prefs.theme ?? 'system';
  const dark = resolvedTheme(prefs) === 'dark';
  return (
    <div className="form-pad">
      <div className="settings-caption">{t.settings.theme}</div>
      <div className="theme-options">
        {(
          [
            ['light', t.settings.themeLight, <Sun size={22} key="s" />],
            ['dark', t.settings.themeDark, <Moon size={22} key="m" />],
            ['system', t.settings.themeSystem, <Smartphone size={22} key="p" />],
          ] as const
        ).map(([id, label, icon]) => (
          <button key={id} className={`theme-opt${theme === id ? ' on' : ''}`} onClick={() => updatePrefs({ theme: id })}>
            {icon}
            <span>{label}</span>
          </button>
        ))}
      </div>

      <div className="settings-caption">{t.settings.accent}</div>
      <div className="swatches">
        {ACCENTS.map((c) => (
          <button
            key={c}
            className={`swatch${(prefs.accent ?? ACCENTS[0]) === c ? ' on' : ''}`}
            style={{ background: c }}
            onClick={() => updatePrefs({ accent: c })}
            aria-label={c}
          />
        ))}
      </div>

      <div className="settings-caption">{t.settings.wallpaper}</div>
      <div className="wallpapers">
        {WALLPAPERS.map((w) => (
          <button
            key={w.id}
            className={`wallpaper${(prefs.wallpaper ?? 'default') === w.id ? ' on' : ''}`}
            style={{ background: dark ? w.dark : w.light }}
            onClick={() => updatePrefs({ wallpaper: w.id })}
          >
            <span>{w.name}</span>
          </button>
        ))}
      </div>

      <div className="settings-caption">{t.settings.fontSize(prefs.fontSize ?? 15)}</div>
      <input
        type="range"
        className="range"
        min={12}
        max={22}
        value={prefs.fontSize ?? 15}
        onChange={(e) => updatePrefs({ fontSize: Number(e.target.value) })}
      />

      <div className="preview-chat" style={{ background: 'var(--wallpaper)' }}>
        <div className="msg-row in first last">
          <div className="swipe-wrap">
            <div className="bubble">
              <div className="msg-text">{t.settings.previewIncoming}<span className="msg-time">12:00</span></div>
            </div>
          </div>
        </div>
        <div className="msg-row out first last">
          <div className="swipe-wrap">
            <div className="bubble">
              <div className="msg-text">{t.settings.previewOutgoing}<span className="msg-time">12:01</span></div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function Notifications() {
  const prefs = useStore((s) => s.prefs);
  const supported = pushSupported();
  const [permission, setPermission] = useState(notificationPermission());
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const ios = /iPhone|iPad/.test(navigator.userAgent) && !window.matchMedia('(display-mode: standalone)').matches;
  const secure = secureUrl(useStore((s) => s.status?.publicUrl));

  useEffect(() => {
    if (!supported) return;
    currentSubscription()
      .then((sub) => setEnabled(!!sub && Notification.permission === 'granted'))
      .catch(() => setEnabled(false));
  }, [supported]);

  async function toggle(on: boolean) {
    setBusy(true);
    try {
      if (on) {
        const ok = await enablePush();
        setPermission(notificationPermission());
        setEnabled(ok);
        toast(ok ? t.settings.pushEnabled : Notification.permission === 'denied' ? t.settings.pushDenied : t.settings.pushFailed);
      } else {
        await disablePush();
        setEnabled(false);
      }
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="form-pad">
      <div className="settings-group">
        <div className="settings-row">
          <div>
            <div>{t.settings.pushTitle}</div>
            <small className="muted-text">{t.settings.pushHint}</small>
          </div>
          <Toggle checked={!!enabled} disabled={!supported || busy || enabled === null} onChange={(v) => void toggle(v)} />
        </div>
        {!supported && secure ? (
          <>
            <p className="muted-text small">{t.settings.pushNeedsHttps}</p>
            <a className="btn small primary" href={secure}>
              {t.settings.openSecure}
            </a>
          </>
        ) : (
          !supported && (
            <p className="muted-text small">{ios && window.isSecureContext ? t.settings.pushIos : t.settings.pushUnsupported}</p>
          )
        )}
        {supported && permission === 'denied' && <p className="muted-text small danger-text">{t.settings.pushDenied}</p>}
      </div>
      <div className="settings-group">
        <div className="settings-row">
          <div>
            <div>{t.settings.soundTitle}</div>
            <small className="muted-text">{t.settings.soundHint}</small>
          </div>
          <Toggle checked={prefs.notifySound !== false} onChange={(v) => updatePrefs({ notifySound: v })} />
        </div>
        <button className="btn small" onClick={playNotificationSound}>
          {t.settings.notifyTest}
        </button>
      </div>
    </div>
  );
}

function PrivacySettings() {
  const me = useStore((s) => s.me)!;
  const [blocked, setBlockedList] = useState<UserDTO[] | null>(null);
  const loadBlocked = () => get<UserDTO[]>('/api/me/blocks').then(setBlockedList).catch(toastError);
  useEffect(() => {
    void loadBlocked();
  }, []);

  async function change(key: keyof Privacy, value: PrivacyValue) {
    try {
      setMe(await put<MeDTO>('/api/me/privacy', { [key]: value }));
    } catch (e) {
      toastError(e);
    }
  }

  const rows: [keyof Privacy, string, string][] = [
    ['lastSeen', t.privacy.lastSeen, t.privacy.lastSeenHint],
    ['avatar', t.privacy.avatar, t.privacy.avatarHint],
    ['groupInvites', t.privacy.groupInvites, t.privacy.groupInvitesHint],
    ['phone', t.privacy.phone, t.privacy.phoneHint],
  ];

  return (
    <div className="form-pad">
      {rows.map(([key, label, hint]) => (
        <div key={key} className="settings-group">
          <div className="settings-caption">{label}</div>
          {(['everybody', 'nobody'] as PrivacyValue[]).map((v) => (
            <label key={v} className="check-row">
              <input type="radio" name={key} checked={me.privacy[key] === v} onChange={() => void change(key, v)} />
              <span>{v === 'everybody' ? t.privacy.everybody : t.privacy.nobody}</span>
            </label>
          ))}
          <small className="muted-text">{hint}</small>
        </div>
      ))}
      <div className="settings-group">
        <div className="settings-caption">{t.privacy.blockedTitle}</div>
        {!blocked && <Spinner />}
        {blocked && !blocked.length && <small className="muted-text">{t.privacy.noBlocked}</small>}
        {blocked?.map((u) => (
          <div key={u.id} className="chat-item compact">
            <Avatar id={u.id} name={fullName(u)} fileId={u.avatarFileId} size={36} />
            <div className="chat-item-body">
              <span className="chat-item-title">{fullName(u)}</span>
              <span className="chat-item-preview">@{u.username}</span>
            </div>
            <button
              className="btn text small"
              onClick={async () => {
                if (await setBlocked(u.id, false)) void loadBlocked();
              }}
            >
              {t.privacy.unblock}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

function Sessions() {
  const [list, setList] = useState<SessionDTO[] | null>(null);
  const load = () => get<SessionDTO[]>('/api/me/sessions').then(setList).catch(toastError);
  useEffect(() => {
    void load();
  }, []);
  if (!list) return <Spinner />;
  const others = list.filter((s) => !s.current);
  const current = list.find((s) => s.current);
  return (
    <div className="form-pad">
      {current && (
        <>
          <div className="settings-caption">{t.settings.currentSession}</div>
          <SessionRow s={current} />
        </>
      )}
      {others.length > 0 && (
        <>
          <button
            className="btn block danger-outline"
            onClick={async () => {
              try {
                await del('/api/me/sessions');
                void load();
              } catch (e) {
                toastError(e);
              }
            }}
          >
            {t.settings.endOtherSessions}
          </button>
          <div className="settings-caption">{t.settings.otherSessions}</div>
          {others.map((s) => (
            <SessionRow
              key={s.id}
              s={s}
              onEnd={async () => {
                try {
                  await del(`/api/me/sessions/${s.id}`);
                  void load();
                } catch (e) {
                  toastError(e);
                }
              }}
            />
          ))}
        </>
      )}
    </div>
  );
}

function SessionRow({ s, onEnd }: { s: SessionDTO; onEnd?: () => void }) {
  return (
    <div className="session-row">
      <Monitor size={26} />
      <div className="session-body">
        <b>{userAgentLabel(s.userAgent)}</b>
        <small>
          {s.ip} · {s.current ? t.settings.online : new Date(s.lastUsedAt).toLocaleString(t.locale, { dateStyle: 'short', timeStyle: 'short' })}
        </small>
      </div>
      {onEnd && (
        <button className="btn text small danger" onClick={onEnd}>
          {t.settings.endSession}
        </button>
      )}
    </div>
  );
}

function About() {
  const status = useStore((s) => s.status);
  return (
    <div className="form-pad about">
      <img src={logoUrl(useStore.getState().status)} alt="" width={96} height={96} />
      <h2>{status?.appName ?? APP_NAME}</h2>
      <div className="muted-text">{t.settings.version(status?.version ?? APP_VERSION)}</div>
      <p>{t.settings.aboutText}</p>
      <div className="about-table">
        <div>
          <span>{t.settings.maxFileSize}</span>
          <b>{status?.maxUploadMb ?? 100} {t.common.mb}</b>
        </div>
        <div>
          <span>{t.settings.server}</span>
          <b>{location.host}</b>
        </div>
      </div>
      <p className="muted-text small">{t.settings.aboutFuture}</p>
    </div>
  );
}
