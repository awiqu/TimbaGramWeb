import { Gift as GiftIcon } from 'lucide-react';
import { openGifts, useGiftEntry } from '../lib/gifts';
import { TwoFactorSettings } from './TwoFactorSettings';
import { PrivacyExceptions } from './PrivacyExceptions';
import type { EmailPrivacyValue, MeDTO, Privacy, PrivacyValue, QuietHours, SessionDTO, UserDTO } from '@timba/shared';
import {
  ADMIN_USERNAME,
  APP_NAME,
  APP_VERSION,
  DEFAULT_QUIET_HOURS,
  PREMIUM_UPLOAD_FACTOR,
  REACTIONS,
  hasAdminPermission,
  minutesToTime,
  timeToMinutes,
} from '@timba/shared';
import {
  ArrowLeft,
  BookOpen,
  Coins,
  Heart,
  Bell,
  LifeBuoy,
  FolderOpen,
  Lock,
  Camera,
  Eye,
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
  ChevronRight,
  Contrast,
  MonitorSmartphone,
  Phone,
  Wallet,
  Gamepad2,
  Dices,
  Pencil,
  Sticker,
  SlidersHorizontal,
  Bot,
  Mail,
  CheckCircle2,
} from 'lucide-react';
import { Suspense, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { ChatDTO } from '@timba/shared';
import { del, get, patch, post, put } from '../lib/api';
import { openExternalLink } from '../lib/externalLinks';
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
import { COLOR_THEMES, currentTheme, resolvedTheme, readGlassMode, setGlassMode } from '../lib/theme';
import { type SidebarView, loadBank, logout, setBlocked, setMe, toast, toastError, ui, updatePrefs, upsertChat, useIsPremium, useStore } from '../store';
import { PARENT_VIEW, sectionOf } from '../lib/desktop';
import { AccountsGroup } from './Accounts';
import { FoldersSettings } from './Folders';
import { BankHistoryView, BankHome, BankTransfer } from './PupsoBank';
import { PremiumScreen, PremiumStar } from './Premium';
import { ProfileIdentity } from './ProfileIdentity';
import { MyProfileModal, ProfilePreviewModal } from './ProfilePreview';
import { ChangeEmailModal, ConfirmPasswordChangeModal } from './BindEmailGate';
import { UserName } from './UserName';
import { useNotificationsUnread } from '../lib/notifications';
import { usePvpWaiting } from '../lib/pvp';
import { openSupportFolder, refreshSupportBadge, useSupport, useSupportFolderBadge } from '../lib/support';
import { NotificationList } from './NotificationList';
import { useBankUnread } from './Tabs';
import { Avatar, Confirm, Spinner, Toggle } from './ui';
import { RichText } from './MessageBubble';
import { themedLogoUrl } from '../lib/branding';
import { applyLabels, clientLabelDefaults, currentLabels } from '../lib/labels';
import type { LabelsDTO } from '@timba/shared';
import { t } from '../strings';
import { StickerPackEditor, StickersSettings } from './Stickers';
import { lazyNamed } from '../lib/lazy';

// the screens that few people open every day are loaded when they are opened (and a little after the start, in the background)
const GamesHome = lazyNamed(() => import('./games/Games'), 'GamesHome');
const CasinoHome = lazyNamed(() => import('./Casino'), 'CasinoHome');
const PvpHome = lazyNamed(() => import('./Pvp'), 'PvpHome');
const PvpMatch = lazyNamed(() => import('./Pvp'), 'PvpMatch');
const SupportHome = lazyNamed(() => import('./Support'), 'SupportHome');
const SupportNew = lazyNamed(() => import('./Support'), 'SupportNew');
const SupportTicket = lazyNamed(() => import('./Support'), 'SupportTicket');
const BotsHome = lazyNamed(() => import('./BotManager'), 'BotsHome');
const BotCreate = lazyNamed(() => import('./BotManager'), 'BotCreate');
const BotPage = lazyNamed(() => import('./BotManager'), 'BotPage');

/**
 * The settings screens. On a phone one of them fills the column; on a computer they take the whole window:
 * the menu stays on the left (`pane="menu"`) and the chosen screen opens on the right (`pane="content"`).
 */
export default function Settings({ pane }: { pane?: 'menu' | 'content' }) {
  const view = useStore((s) => s.sidebar);
  const ticketId = useStore((s) => s.supportTicketId);
  const back = () => ui.setSidebar(PARENT_VIEW[view] ?? 'settings');
  const titles: Record<string, string> = {
    settings: t.settings.title,
    profile: t.settings.editProfile,
    appearance: t.settings.appearance,
    notifications: t.settings.notifications,
    folders: t.folders.title,
    privacy: t.privacy.title,
    sessions: t.settings.sessions,
    about: t.settings.about,
    pupsobank: t.bank.title,
    bankTransfer: t.bank.transferTitle,
    bankHistory: t.bank.history,
    bankNotifications: t.notify.title,
    supportNotifications: t.notify.supportTitle,
    premium: t.premium.title,
    games: t.games.title,
    casino: t.casino.title,
    stickers: t.stickers.title,
    stickerPack: t.stickers.title,
    pvp: t.pvp.title,
    pvpMatch: t.pvp.title,
    support: t.support.button,
    supportNew: t.tickets.new,
    supportTicket: t.tickets.ticketTitle(ticketId ?? 0),
    advanced: t.settings.advanced,
    bots: t.bots.mgr.title,
    botNew: t.bots.mgr.newTitle,
    bot: t.bots.mgr.rowBots,
  };
  const grouped = view === 'settings' || view === 'appearance' || view === 'folders';
  if (pane === 'menu') {
    return (
      <>
        <div className="side-head settings-top">
          <span className="side-title">{t.settings.menuTitle}</span>
          <button className="head-pill" onClick={() => ui.setSidebar('profile')}>
            {t.settings.edit}
          </button>
        </div>
        <div className="side-body scroll grouped settings-menu">
          <SettingsHome showProfile={false} />
        </div>
      </>
    );
  }
  if (pane === 'content' && view === 'settings') {
    return (
      <div className="empty-main">
        <div className="empty-pill">{t.settings.pickSection}</div>
      </div>
    );
  }
  return (
    <>
      {view === 'settings' ? (
        <div className="side-head settings-top">
          <span className="side-title">{t.settings.menuTitle}</span>
          <button className="head-pill" onClick={() => ui.setSidebar('profile')}>
            {t.settings.edit}
          </button>
        </div>
      ) : (
        <div className="side-head centered settings-section-head">
          {pane && !PARENT_VIEW[view] ? (
            <span className="icon-btn" />
          ) : (
            <button className="icon-btn" onClick={back} aria-label={t.common.back}>
              <ArrowLeft size={22} />
            </button>
          )}
          <div className="side-title">{titles[view]}</div>
          <span className="icon-btn" />
        </div>
      )}
      {/* a new element per screen: the scroll position of the previous one must not carry over */}
      <div key={view} className={`side-body${view === 'supportTicket' ? ' flush' : ' scroll'}${grouped ? ' grouped' : ''}${view === 'settings' ? ' settings-menu' : ''}`}>
        <Suspense fallback={<Spinner />}>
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
          {view === 'bankHistory' && <BankHistoryView />}
          {view === 'bankNotifications' && <NotificationList kind="bank" />}
          {view === 'premium' && <PremiumScreen />}
          {view === 'games' && <GamesHome />}
          {view === 'casino' && <CasinoHome />}
          {view === 'stickers' && <StickersSettings />}
          {view === 'stickerPack' && <StickerPackEditor />}
          {view === 'pvp' && <PvpHome />}
          {view === 'pvpMatch' && <PvpMatch />}
          {view === 'support' && <SupportHome />}
          {view === 'supportNew' && <SupportNew />}
          {view === 'supportTicket' && <SupportTicket />}
          {view === 'supportNotifications' && <NotificationList kind="support" />}
          {view === 'advanced' && <AdvancedSettings />}
          {view === 'bots' && <BotsHome />}
          {view === 'botNew' && <BotCreate />}
          {view === 'bot' && <BotPageView />}
        </Suspense>
      </div>
    </>
  );
}

/** An iOS settings group: rows with a colored icon, a label, a value and a chevron. */
function Group({ children }: { children: React.ReactNode }) {
  return <div className="ios-group">{children}</div>;
}

function Row({
  icon,
  color,
  label,
  value,
  onClick,
  danger,
  badge,
  valueClass,
  to,
}: {
  icon: React.ReactNode;
  color: string;
  label: string;
  value?: string;
  onClick?: () => void;
  danger?: boolean;
  badge?: number;
  valueClass?: string;
  /** the screen this row opens: the row is marked while that screen (or one inside it) is open */
  to?: SidebarView;
}) {
  const open = useStore((s) => !!to && sectionOf(s.sidebar) === to);
  return (
    <button className={`ios-row${danger ? ' danger' : ''}${open ? ' open' : ''}`} onClick={to ? () => ui.setSidebar(to) : onClick}>
      <span className="ios-icon" style={{ background: color, ['--icon-color' as string]: color }}>
        {icon}
      </span>
      <span className="ios-label">{label}</span>
      {badge ? <span className="badge">{badge}</span> : null}
      {value && <span className={`ios-value${valueClass ? ` ${valueClass}` : ''}`}>{value}</span>}
      {!danger && <ChevronRight size={18} className="ios-chevron" />}
    </button>
  );
}

/** «Расширенные настройки»: what is for people who build things (the bots). */
function AdvancedSettings() {
  const [count, setCount] = useState<number | null>(null);
  useEffect(() => {
    get<{ bots: unknown[] }>('/api/mybots').then((r) => setCount(r.bots.length)).catch(() => {});
  }, []);
  return (
    <>
      <div className="bm-advanced-hint">{t.bots.mgr.advancedHint}</div>
      <Group>
        <Row icon={<Bot size={19} />} color="#3b82ee" label={t.bots.mgr.rowBots} value={count ? String(count) : undefined} to="bots" />
      </Group>
    </>
  );
}

function BotPageView() {
  const id = useStore((s) => s.botManageId);
  if (!id) return null;
  return <BotPage id={id} onGone={() => ui.setSidebar('bots')} />;
}

function SettingsHome({ showProfile = true }: { showProfile?: boolean }) {
  const me = useStore((s) => s.me)!;
  const giftCount = useGiftEntry({ type: 'user', id: me.id }, me.id).data?.count;
  const balance = useStore((s) => s.bank?.balance);
  // support-privileged admins keep tickets in the «Поддержка» chat folder; the admin panel keeps payments to check
  const ownTickets = useSupport((s) => s.unread) + useNotificationsUnread('support');
  const folderBadge = useSupportFolderBadge();
  const hasSupportPerm = hasAdminPermission(me, 'support');
  const unreadTickets = hasSupportPerm ? folderBadge : ownTickets;
  const adminTopups = useSupport((s) => s.adminTopups);
  const adminBadge = hasAdminPermission(me, 'bank') ? adminTopups : 0;
  const bankUnread = useBankUnread();
  const pvpWaiting = usePvpWaiting();
  const premium = useIsPremium();
  const bonusAt = useStore((s) => s.me?.premiumBonusAt ?? null);
  const bonusReady = premium && bonusAt !== null && bonusAt <= Date.now();
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [ownProfile, setOwnProfile] = useState(false);
  const navigate = useNavigate();
  useEffect(() => {
    void loadBank();
    refreshSupportBadge();
  }, []);
  const openSaved = async () => {
    try {
      const c = await post<ChatDTO>('/api/chats/private', { userId: me.id });
      upsertChat(c);
      ui.setSidebar('chats');
      navigate(`/c/${c.id}`);
    } catch (e) {
      toastError(e);
    }
  };
  return (
    <>
      {showProfile && <ProfileIdentity user={me} tags={me.tags} size={78} subtitle={`@${me.username}`} />}
      <AccountsGroup />
      <Group>
        <Row icon={<User size={19} />} color="#e35970" label={t.settings.profile} onClick={() => setOwnProfile(true)} />
      </Group>
      <Group>
        <Row icon={<Bookmark size={18} />} color="#2f7cf6" label={t.common.savedMessages} onClick={() => void openSaved()} />
        <Row icon={<Phone size={18} />} color="#34a975" label={t.settings.recentCalls} onClick={() => ui.setSidebar('calls')} />
        <Row icon={<MonitorSmartphone size={18} />} color="#cc7623" label={t.settings.sessions} to="sessions" />
        <Row icon={<FolderOpen size={18} />} color="#258fbc" label={t.folders.title} to="folders" />
        <Row icon={<Sticker size={18} />} color="#3d6fe0" label={t.stickers.title} to="stickers" />
      </Group>
      <Group>
        <Row icon={<Bell size={18} />} color="#e35951" label={t.settings.notifications} to="notifications" />
        <Row icon={<Lock size={18} />} color="#74748b" label={t.privacy.title} to="privacy" />
        <Row icon={<Contrast size={18} />} color="#258fbc" label={t.settings.appearance} to="appearance" />
      </Group>
      <Group>
        <Row
          icon={<Wallet size={19} />}
          color="#2f7cf6"
          label={t.bank.title}
          value={balance !== undefined ? t.bank.coins(balance) : undefined}
          badge={bankUnread}
          to="pupsobank"
        />
        <Row icon={<GiftIcon size={19} />} color="#208c8d" label={t.gifts.title}
          value={giftCount?.toLocaleString(t.locale)}
          onClick={() => openGifts({ tab: 'catalog' })} />
        <Row
          icon={<PremiumStar size={20} className="on-white" />}
          color="#6f5bd6"
          label={t.premium.row}
          value={bonusReady ? t.premium.bonusRow : premium ? t.premium.active : undefined}
          valueClass={bonusReady ? 'prem-bonus-row' : undefined}
          to="premium"
        />
      </Group>
      <Group>
        <Row
          icon={<LifeBuoy size={18} />}
          color="#ff9f0a"
          label={t.support.button}
          badge={unreadTickets}
          {...(hasSupportPerm ? { onClick: openSupportFolder } : { to: 'support' as const })}
        />
        <Row icon={<BookOpen size={18} />} color="#30b0c7" label={t.settings.help} onClick={() => openExternalLink('/site/')} />
        <Row icon={<SlidersHorizontal size={18} />} color="#636366" label={t.settings.advanced} to="advanced" />
        <Row icon={<Info size={18} />} color="#5856d6" label={t.settings.about} to="about" />
        {me.isAdmin && (
          <Row icon={<ShieldAlert size={18} />} color="#af52de" label={t.settings.adminPanel} badge={adminBadge} onClick={() => ui.openAdmin()} />
        )}
      </Group>
      <Group>
        <Row icon={<Gamepad2 size={18} />} color="#7b5cff" label={t.games.title} badge={pvpWaiting} to="games" />
        <Row icon={<Dices size={18} />} color="#e0a82e" label={t.casino.title} to="casino" />
      </Group>
      <Group>
        <Row icon={<LogOut size={18} />} color="#ff3b30" label={t.settings.logout} danger onClick={() => setConfirmLogout(true)} />
      </Group>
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
      {ownProfile && <MyProfileModal onClose={() => setOwnProfile(false)} />}
    </>
  );
}

function ProfileEdit() {
  const [preview, setPreview] = useState(false);
  const me = useStore((s) => s.me)!;
  const giftCount = useGiftEntry({ type: 'user', id: me.id }, me.id).data?.count;
  const emailEnabled = useStore((s) => s.status?.emailEnabled !== false);
  const [firstName, setFirstName] = useState(me.firstName);
  const [lastName, setLastName] = useState(me.lastName);
  const [username, setUsername] = useState(me.username);
  const [bio, setBio] = useState(me.bio);
  const [phone, setPhone] = useState(me.phone ? formatPhone(me.phone) : '');
  const [busy, setBusy] = useState(false);
  const [oldPass, setOldPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [passBusy, setPassBusy] = useState(false);
  const [emailModalOpen, setEmailModalOpen] = useState(false);
  const [pwCodeModal, setPwCodeModal] = useState<{ maskedEmail: string; cooldownSec: number } | null>(null);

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
    <div className="form-pad profile-form">
      <Row icon={<GiftIcon size={19} />} color="#3f86a3" label={t.gifts.title}
        value={giftCount?.toLocaleString(t.locale)}
        onClick={() => openGifts({ tab: 'showcase', owner: { type: 'user', id: me.id } })} />
      {preview && <ProfilePreviewModal onClose={() => setPreview(false)} />}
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
        <button className="btn small profile-view-btn" onClick={() => setPreview(true)}>
          <Eye size={15} /> {t.settings.viewProfile}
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
            disabled={me.username.toLowerCase() === ADMIN_USERNAME}
            onChange={(e) => setUsername(e.target.value.replace(/^@/, '').replace(/\s/g, ''))}
          />
        </div>
      </label>
      <div className="field">
        <span>Электронная почта</span>
        <div className="email-profile-box">
          <div className="email-profile-info">
            <Mail size={18} />
            {me.email ? (
              <div>
                <div className="email-profile-addr">
                  <b>{me.email}</b>
                  <span className="email-verified-chip">
                    <CheckCircle2 size={13} /> подтверждена
                  </span>
                </div>
                <small className="muted-text">Используется для входа и восстановления пароля</small>
              </div>
            ) : (
              <div>
                <div className="danger-text">Почта не привязана</div>
                <small className="muted-text">Привяжите почту для защиты аккаунта</small>
              </div>
            )}
          </div>
          <button type="button" className="btn small" onClick={() => setEmailModalOpen(true)}>
            {me.email ? 'Сменить' : 'Привязать'}
          </button>
        </div>
      </div>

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
        disabled={!oldPass || newPass.length < 6 || passBusy}
        onClick={async () => {
          setPassBusy(true);
          try {
            if (emailEnabled) {
              if (!me.email) {
                setEmailModalOpen(true);
                toast('Сначала привяжите электронную почту', 'error');
                return;
              }
              const res = await post<{ maskedEmail: string; cooldownSec: number }>('/api/me/password/send-code', {
                oldPassword: oldPass,
                newPassword: newPass,
              });
              setPwCodeModal({ maskedEmail: res.maskedEmail, cooldownSec: res.cooldownSec || 60 });
            } else {
              await post('/api/me/password', { oldPassword: oldPass, newPassword: newPass });
              setOldPass('');
              setNewPass('');
              toast(t.settings.passwordChanged);
            }
          } catch (e) {
            toastError(e);
          } finally {
            setPassBusy(false);
          }
        }}
      >
        {passBusy ? 'Отправляем код…' : t.settings.changePasswordButton}
      </button>

      {emailModalOpen && <ChangeEmailModal currentEmail={me.email} onClose={() => setEmailModalOpen(false)} />}
      {pwCodeModal && (
        <ConfirmPasswordChangeModal
          oldPassword={oldPass}
          newPassword={newPass}
          maskedEmail={pwCodeModal.maskedEmail}
          initialCooldown={pwCodeModal.cooldownSec}
          onClose={() => setPwCodeModal(null)}
          onSuccess={() => {
            setPwCodeModal(null);
            setOldPass('');
            setNewPass('');
            toast(t.settings.passwordChanged);
          }}
        />
      )}
    </div>
  );
}

const FONT_MIN = 13;
const FONT_MAX = 21;

function Appearance() {
  const [glass, setGlass] = useState(readGlassMode);
  const prefs = useStore((s) => s.prefs);
  const theme = prefs.theme ?? 'dark';
  const dark = resolvedTheme(prefs) === 'dark';
  const current = currentTheme(prefs).id;
  const size = prefs.fontSize ?? 15;
  return (
    <div className="appearance">
      <div className="ios-caption">Цвет иконок</div>
      <div className="ios-group colorful-icons-setting">
        <div className="settings-row">
          <div><span id="colorful-icons-label">Разноцветные иконки</span><small id="colorful-icons-hint">Цветные значки разделов, как в прежнем оформлении</small></div>
          <Toggle checked={!!prefs.colorfulIcons} onChange={(value) => updatePrefs({ colorfulIcons: value })} label="Разноцветные иконки" />
        </div>
        <div className="colorful-icons-preview" aria-hidden="true">
          <span className="ios-icon" style={{ '--icon-color': '#518ff5' } as React.CSSProperties}><FolderOpen size={20} /></span>
          <span className="ios-icon" style={{ '--icon-color': '#fa9f42' } as React.CSSProperties}><Bell size={20} /></span>
          <span className="ios-icon" style={{ '--icon-color': '#9b73eb' } as React.CSSProperties}><Heart size={20} /></span>
        </div>
      </div>
      <div className="ios-caption" id="glass-label">{t.settings.glassTitle}</div>
      <div className="segmented" role="group" aria-labelledby="glass-label">
        {(['auto', 'glass', 'solid'] as const).map(mode => (
          <button type="button" key={mode} aria-pressed={glass === mode} className={glass === mode ? 'on' : ''}
            onClick={() => { setGlassMode(mode); setGlass(mode); }}>
            {t.settings.glassModes[mode]}
          </button>
        ))}
      </div>
      <div className="ios-footnote">{t.settings.glassHint}</div>
      <div className="ios-caption">{t.settings.textSize}</div>
      <div className="ios-group font-size-card">
        <span className="font-a small">A</span>
        <div className="tick-slider">
          <div className="ticks">
            {Array.from({ length: FONT_MAX - FONT_MIN + 1 }, (_, i) => (
              <i key={i} className={FONT_MIN + i <= size ? 'on' : ''} />
            ))}
          </div>
          <input
            type="range"
            min={FONT_MIN}
            max={FONT_MAX}
            step={1}
            value={Math.min(FONT_MAX, Math.max(FONT_MIN, size))}
            onChange={(e) => updatePrefs({ fontSize: Number(e.target.value) })}
            aria-label={t.settings.textSize}
            style={{ '--fill': `${((size - FONT_MIN) / (FONT_MAX - FONT_MIN)) * 100}%` } as React.CSSProperties}
          />
        </div>
        <span className="font-a big">A</span>
      </div>

      <div className="ios-caption">{t.settings.theme}</div>
      <div className="segmented">
        {(
          [
            ['system', t.settings.themeSystem],
            ['light', t.settings.themeLight],
            ['dark', t.settings.themeDark],
          ] as const
        ).map(([id, label]) => (
          <button key={id} className={theme === id ? 'on' : ''} onClick={() => updatePrefs({ theme: id })}>
            {label}
          </button>
        ))}
      </div>

      <div className="ios-caption">{t.settings.colorTheme}</div>
      <div className="ios-group theme-card">
        <div className="theme-preview" style={{ background: 'var(--wallpaper)' }}>
          <div className="msg-row in first last">
            <div className="swipe-wrap">
              <div className="bubble">
                <div className="msg-text">
                  {t.settings.previewIncoming}
                  <span className="msg-time">12:48</span>
                </div>
              </div>
            </div>
          </div>
          <div className="msg-row out first last">
            <div className="swipe-wrap">
              <div className="bubble">
                <div className="msg-text">
                  {t.settings.previewOutgoing}
                  <span className="msg-time">12:51</span>
                </div>
              </div>
            </div>
          </div>
          <div className="msg-row in first last">
            <div className="swipe-wrap">
              <div className="bubble">
                <div className="msg-text">
                  {t.settings.previewIncoming2}
                  <span className="msg-time">12:54</span>
                </div>
              </div>
            </div>
          </div>
        </div>
        <div className="theme-list">
          {COLOR_THEMES.map((th) => {
            const on = th.id === current;
            return (
              <button key={th.id} className={`theme-item${on ? ' on' : ''}`} onClick={() => updatePrefs({ colorTheme: th.id })}>
                <span className="theme-thumb" style={{ background: dark ? th.dark : th.light }}>
                  <i className="in" />
                  <i className="out" style={{ background: `${th.accent}` }} />
                </span>
                <span>{th.name}</span>
              </button>
            );
          })}
        </div>
      </div>
      <div className="ios-footnote">{t.settings.colorThemeHint}</div>

      <div className="ios-caption">{t.settings.quickReaction}</div>
      <div className="ios-group quick-reaction-grid" role="radiogroup" aria-label={t.settings.quickReaction}>
        {REACTIONS.map((e) => {
          const on = (prefs.quickReaction ?? '❤️') === e;
          return (
            <button key={e} role="radio" aria-checked={on} className={on ? 'on' : ''} onClick={() => updatePrefs({ quickReaction: e })}>
              {e}
            </button>
          );
        })}
      </div>
      <div className="ios-footnote">{t.settings.quickReactionHint}</div>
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
      <QuietHoursSettings />
    </div>
  );
}

function QuietHoursSettings() {
  const prefs = useStore((s) => s.prefs);
  const q = prefs.quietHours ?? { ...DEFAULT_QUIET_HOURS, on: false };
  // the device's time zone goes with the setting: the server decides about pushes in the user's local time
  const save = (patch: Partial<QuietHours>) =>
    updatePrefs({ quietHours: { ...q, ...patch, tz: new Date().getTimezoneOffset() } });
  const time = (key: 'from' | 'to') => (
    <input
      type="time"
      value={minutesToTime(q[key])}
      onChange={(e) => {
        const m = timeToMinutes(e.target.value);
        if (m !== null) save({ [key]: m });
      }}
    />
  );
  return (
    <div className="settings-group">
      <div className="settings-row">
        <div>
          <div>{t.settings.quietTitle}</div>
          <small className="muted-text">{t.settings.quietHint}</small>
        </div>
        <Toggle checked={q.on} onChange={(v) => save({ on: v })} />
      </div>
      {q.on && (
        <div className="settings-row quiet-times">
          <span>{t.settings.quietFrom}</span>
          {time('from')}
          <span>{t.settings.quietTo}</span>
          {time('to')}
        </div>
      )}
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

  async function change(key: Exclude<keyof Privacy, 'exceptions'>, value: PrivacyValue | EmailPrivacyValue) {
    try {
      setMe(await put<MeDTO>('/api/me/privacy', { [key]: value }));
    } catch (e) {
      toastError(e);
    }
  }

  const rows: [Exclude<keyof Privacy, 'email' | 'exceptions'>, string, string][] = [
    ['lastSeen', t.privacy.lastSeen, t.privacy.lastSeenHint],
    ['avatar', t.privacy.avatar, t.privacy.avatarHint],
    ['groupInvites', t.privacy.groupInvites, t.privacy.groupInvitesHint],
    ['phone', t.privacy.phone, t.privacy.phoneHint],
  ];

  const emailOptions: [EmailPrivacyValue, string][] = [
    ['everybody', t.privacy.everybody],
    ['contacts', 'Мои контакты'],
    ['nobody', t.privacy.nobody],
  ];

  return (
    <div className="form-pad">
      {rows.map(([key, label, hint]) => (
        <div key={key} className="settings-group">
          <div className="settings-caption">{label}</div>
          {(['everybody', 'contacts', 'nobody'] as PrivacyValue[]).map((v) => (
            <label key={v} className="check-row">
              <input type="radio" name={key} checked={me.privacy[key] === v} onChange={() => void change(key, v)} />
              <span>{v === 'everybody' ? t.privacy.everybody : v === 'contacts' ? t.enhance.contacts : t.privacy.nobody}</span>
            </label>
          ))}
          <small className="muted-text">{hint}</small>
          <PrivacyExceptions field={key} />
        </div>
      ))}
      <div className="settings-group">
        <div className="settings-caption">Электронная почта</div>
        {emailOptions.map(([v, label]) => (
          <label key={v} className="check-row">
            <input type="radio" name="email" checked={(me.privacy.email ?? 'nobody') === v} onChange={() => void change('email', v)} />
            <span>{label}</span>
          </label>
        ))}
        <small className="muted-text">Кто видит адрес вашей почты в профиле (по умолчанию скрыт от всех).</small>
      </div>
      <PrivacyExceptions field="email" />
      <TwoFactorSettings />
      <div className="settings-group">
        <div className="settings-caption">{t.privacy.blockedTitle}</div>
        {!blocked && <Spinner />}
        {blocked && !blocked.length && <small className="muted-text">{t.privacy.noBlocked}</small>}
        {blocked?.map((u) => (
          <div key={u.id} className="chat-item compact">
            <Avatar id={u.id} name={fullName(u)} fileId={u.avatarFileId} size={36} />
            <div className="chat-item-body">
              <span className="chat-item-title"><UserName user={u} /></span>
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

const ABOUT_KEY = 'settings.aboutText';

function About() {
  const status = useStore((s) => s.status);
  const canEditLabels = useStore((s) => hasAdminPermission(s.me, 'settings'));
  const premium = useIsPremium();
  const baseMb = status?.maxUploadMb ?? 100;
  const [editing, setEditing] = useState<string | null>(null);
  const [, rerender] = useState(0);
  const builtIn = clientLabelDefaults.find((d) => d.key === ABOUT_KEY)?.text ?? '';

  async function saveAbout(text: string | null) {
    try {
      const dto = await put<LabelsDTO>('/api/admin/labels', { set: { [ABOUT_KEY]: text === builtIn ? null : text } });
      applyLabels(dto);
      setEditing(null);
      rerender((n) => n + 1);
      toast(t.admin.labelsSaved);
    } catch (e) {
      toastError(e);
    }
  }

  return (
    <div className="form-pad about">
      <img src={themedLogoUrl(useStore.getState().status)} alt="" width={96} height={96} />
      <h2>{status?.appName ?? APP_NAME}</h2>
      <div className="muted-text">{t.settings.version(status?.version ?? APP_VERSION)}</div>
      {editing === null ? (
        <p className="pre-wrap">
          <RichText text={t.settings.aboutText} />
        </p>
      ) : (
        <div className="about-editor">
          <textarea value={editing} onChange={(e) => setEditing(e.target.value)} rows={5} maxLength={2000} autoFocus />
          <div className="row gap">
            <button className="btn small primary" disabled={!editing.trim()} onClick={() => void saveAbout(editing.trim())}>
              {t.common.save}
            </button>
            <button className="btn small" onClick={() => setEditing(null)}>
              {t.common.cancel}
            </button>
            {ABOUT_KEY in currentLabels().labels && (
              <button className="btn small text" onClick={() => void saveAbout(null)}>
                {t.settings.aboutEditReset}
              </button>
            )}
          </div>
        </div>
      )}
      <div className="about-table">
        <div>
          <span>{t.settings.maxFileSize}</span>
          <b>{t.settings.megabytes(premium ? baseMb * PREMIUM_UPLOAD_FACTOR : baseMb)}</b>
        </div>
        {premium ? (
          <small className="about-limit-note">{t.settings.uploadLimitPremium(baseMb)}</small>
        ) : (
          <button className="about-limit-note link" onClick={() => ui.setSidebar('premium')}>
            {t.settings.uploadLimitUpsell(baseMb * PREMIUM_UPLOAD_FACTOR)}
          </button>
        )}
      </div>
      {canEditLabels && editing === null && (
        <div className="about-admin row gap">
          <button className="btn small" onClick={() => setEditing(t.settings.aboutText)}>
            <Pencil size={14} /> {t.settings.aboutEdit}
          </button>
          <button className="btn small text" onClick={() => ui.openAdmin({ tab: 'labels' })}>
            {t.settings.aboutAllLabels}
          </button>
        </div>
      )}
      {status?.donateUrl && (
        <div className="donate-box">
          <a className="btn primary donate-btn" href={status.donateUrl} target="_blank" rel="noopener noreferrer">
            <Heart size={18} /> {t.settings.donate}
          </a>
          <small className="muted-text">{t.settings.donateHint}</small>
        </div>
      )}
    </div>
  );
}
