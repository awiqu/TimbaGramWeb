import AdminAutopost from './AdminAutopost';
import type {
  AdminChatDTO,
  AdminGroupDTO,
  AdminStats,
  AdminUserDTO,
  AppStatus,
  ChatDTO,
  DeviceAccessDTO,
  MeDTO,
  MessageDTO,
  UserDTO,
} from '@timba/shared';
import { hasAdminPermission } from '@timba/shared';
import {
  ArrowLeft,
  BellRing,
  Bot,
  Coins,
  Crown,
  BarChart3,
  ChevronRight,
  CreditCard,
  Database,
  FileText,
  Lock,
  Megaphone,
  MessageCircle,
  MessagesSquare,
  Palette,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  TrendingUp,
  Users,
  UsersRound,
  X,
  HardDrive,
  Gamepad2,
  Gift,
  Medal,
  Type,
} from 'lucide-react';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { useSwipeBack } from '../lib/swipeBack';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { API_BASE, del, fileUrl, get, post, put } from '../lib/api';
import { themedLogoUrl } from '../lib/branding';
import { chatListTime, dayLabel, fileSize, fullName, lastSeen, messagePreview, nameColor, timeHM } from '../lib/format';
import { type AdminTab, toast, toastError, ui, upsertChat, useStore } from '../store';
import { refreshSupportBadge, useSupport } from '../lib/support';
import { getSocket } from '../lib/socket';
import AdminBadges from './AdminBadges';
import AdminBank from './AdminBank';
import AdminGifts from './gifts/AdminGifts';
import AdminDatabase from './AdminDatabase';
import AdminBots from './AdminBots';
import AdminGames from './AdminGames';
import AdminLabels from './AdminLabels';
import AdminNotificationCenter from './AdminNotificationCenter';
import AdminRoles from './AdminRoles';
import AdminUploads from './AdminUploads';
import { BoostModal } from './GroupModals';
import AdminPremium from './AdminPremium';
import { PremiumStar } from './Premium';
import { AdminUserModal, BannedDevicesModal } from './AdminUser';
import { Avatar, Confirm, Spinner, Toggle } from './ui';
import { t } from '../strings';
import { UserName } from './UserName';

// ---------- sections ----------
// The panel keeps growing, so every section lives in this list: the sidebar (a full-screen menu on phones)
// and the search are built from it. A new feature = a new entry here, or a new item in an existing one.

type NavGroup = 'main' | 'people' | 'money' | 'app';

interface SectionItem {
  label: string;
  /** data-anchor of the block inside the section to scroll to */
  anchor?: string;
}

interface Section {
  id: AdminTab;
  group: NavGroup;
  label: string;
  hint: string;
  icon: ReactNode;
  /** icon background in the section list */
  color: string;
  /** what the search finds inside the section */
  items: SectionItem[];
  /** the section scrolls itself (full-height lists, chat readers) */
  flush?: boolean;
}

const groupLabels = (): Record<NavGroup, string> => ({
  main: t.admin.navGroupMain,
  people: t.admin.navGroupPeople,
  money: t.admin.navGroupMoney,
  app: t.admin.navGroupApp,
});

const sections = (): Section[] => [
  {
    id: 'stats',
    group: 'main',
    label: t.admin.tabStats,
    hint: t.admin.hintStats,
    icon: <BarChart3 size={18} />,
    color: '#007aff',
    items: [{ label: t.admin.chartTitle }, { label: t.admin.topSenders }, { label: t.admin.statStorage }],
  },
  {
    id: 'notifications',
    group: 'main',
    label: 'Центр уведомлений',
    hint: 'Рассылки Push и Email, расписание, шаблоны и SMTP',
    icon: <BellRing size={18} />,
    color: '#18c29c',
    items: [
      { label: 'Новая рассылка' },
      { label: 'Push-уведомления' },
      { label: 'Email-рассылка' },
      { label: 'Запланированные рассылки' },
      { label: 'Шаблоны рассылок' },
      { label: 'Проверка SMTP' },
    ],
  },
  {
    id: 'users',
    group: 'people',
    label: t.admin.tabUsers,
    hint: t.admin.hintUsers,
    icon: <Users size={18} />,
    color: '#34c759',
    items: [
      { label: t.admin.searchUsers },
      { label: t.admin.banButton },
      { label: t.admin.setPassword },
      { label: t.admin.endSessions },
      { label: t.admin.impersonate },
      { label: t.admin.deleteAccount },
      { label: t.premium.title },
      { label: t.gifts.title },
    ],
  },
  {
    id: 'admins',
    group: 'people',
    label: 'Администраторы',
    hint: 'Команда админов, гибкие права доступа и передача владельца',
    icon: <Crown size={18} />,
    color: '#af52de',
    items: [
      { label: 'Назначить администратора' },
      { label: 'Гибкие права доступа' },
      { label: 'Передача главных прав' },
    ],
  },
  {
    id: 'badges',
    group: 'people',
    label: t.admin.tabBadges,
    hint: t.admin.hintBadges,
    icon: <Medal size={18} />,
    color: '#ff9f0a',
    items: [{ label: t.awards.badgeNew }, { label: t.awards.badgeName }],
  },
  {
    id: 'autopost', group: 'people', label: t.autopost.tab, hint: t.autopost.hint,
    icon: <FileText size={18} />, color: '#18ad90', items: [{ label: t.autopost.add }],
  },
  {
    id: 'chats',
    group: 'people',
    label: t.admin.tabChats,
    hint: t.admin.hintChats,
    icon: <MessagesSquare size={18} />,
    color: '#5ac8fa',
    items: [{ label: t.admin.openChats }, { label: t.admin.sendAs }, { label: t.admin.deleteMsg }],
    flush: true,
  },
  {
    id: 'groups',
    group: 'people',
    label: t.admin.tabGroups,
    hint: t.admin.hintGroups,
    icon: <UsersRound size={18} />,
    color: '#5856d6',
    items: [{ label: t.admin.searchGroups }, { label: t.admin.boostTitle }, { label: t.admin.deleteGroupText }],
  },
  {
    id: 'bots',
    group: 'people',
    label: t.admin.tabBots,
    hint: t.admin.hintBots,
    icon: <Bot size={18} />,
    color: '#0a84ff',
    items: [{ label: t.bots.adminTitle }, { label: t.bots.adminDelete }, { label: t.bots.adminRevoke }],
  },
  {
    id: 'games',
    group: 'people',
    label: t.admin.tabGames,
    hint: t.admin.hintGames,
    icon: <Gamepad2 size={18} />,
    color: '#30d158',
    items: [
      { label: t.adminGames.title },
      { label: t.adminGames.search },
      { label: t.adminGames.has.yes },
      { label: t.adminGames.reset },
      { label: t.adminGames.backups },
    ],
  },
  {
    id: 'gifts',
    group: 'money',
    label: t.gifts.title,
    hint: t.gifts.admin.hint,
    icon: <Gift size={18} />,
    color: '#3f86a3',
    items: [{ label: t.gifts.admin.newRelease }, { label: t.gifts.admin.rollout }, { label: t.gifts.admin.moderation }],
  },
  {
    id: 'bank',
    group: 'money',
    label: t.admin.tabBank,
    hint: t.admin.hintBank,
    icon: <Coins size={18} />,
    color: '#ffcc00',
    items: [
      { label: t.admin.bankTopups },
      { label: t.admin.bankPromos },
      { label: t.admin.bankSettings },
      { label: t.admin.bankStart },
      { label: t.admin.bankInfinite },
      { label: t.admin.bankFreeze },
      { label: t.admin.bankJournal },
    ],
  },
  {
    id: 'premium',
    group: 'money',
    label: t.admin.tabPremium,
    hint: t.admin.hintPremium,
    icon: <PremiumStar size={18} />,
    color: '#ff9f0a',
    items: [{ label: t.premium.promosTitle }, { label: t.premium.promoForever }, { label: t.premium.promoCreate }],
  },
  {
    id: 'payments',
    group: 'money',
    label: t.admin.tabPayments,
    hint: t.admin.hintPayments,
    icon: <CreditCard size={18} />,
    color: '#af52de',
    items: [
      { label: t.premium.title, anchor: 'premium' },
      { label: t.admin.premiumUrl, anchor: 'premium' },
      { label: t.admin.premiumPrice, anchor: 'premium' },
      { label: t.admin.sectionTopup, anchor: 'topup' },
      { label: t.admin.sectionDonate, anchor: 'donate' },
    ],
  },
  {
    id: 'brand',
    group: 'app',
    label: t.admin.tabBrand,
    hint: t.admin.hintBrand,
    icon: <Palette size={18} />,
    color: '#ff2d55',
    items: [
      { label: t.admin.appName, anchor: 'name' },
      { label: t.admin.version, anchor: 'name' },
      { label: t.admin.forceReload, anchor: 'name' },
      { label: t.admin.sectionLogo, anchor: 'logo' },
    ],
  },
  {
    id: 'access',
    group: 'app',
    label: t.admin.sectionAccess,
    hint: t.admin.hintAccess,
    icon: <Lock size={18} />,
    color: '#ff3b30',
    items: [
      { label: t.admin.maintenance, anchor: 'maintenance' },
      { label: t.admin.maintenanceMessage, anchor: 'maintenance' },
      { label: t.admin.registrationOpen, anchor: 'registration' },
      { label: t.admin.deviceAccess, anchor: 'registration' },
    ],
  },
  {
    id: 'features',
    group: 'app',
    label: t.admin.sectionFeatures,
    hint: t.admin.hintFeatures,
    icon: <SlidersHorizontal size={18} />,
    color: '#8e8e93',
    items: [
      { label: t.admin.groupCreation, anchor: 'features' },
      { label: t.admin.channelCreation, anchor: 'features' },
      { label: t.admin.uploadsEnabled, anchor: 'features' },
      { label: t.admin.maxUpload, anchor: 'upload' },
      { label: t.admin.supportBot, anchor: 'support' },
    ],
  },
  {
    id: 'messages',
    group: 'app',
    label: t.admin.tabMessages,
    hint: t.admin.hintMessages,
    icon: <Megaphone size={18} />,
    color: '#30b0c7',
    items: [
      { label: t.admin.sectionAnnouncement, anchor: 'announcement' },
      { label: t.admin.sectionBroadcast, anchor: 'broadcast' },
    ],
  },
  {
    id: 'uploads',
    group: 'app',
    label: t.admin.tabUploads,
    hint: t.admin.hintUploads,
    icon: <HardDrive size={18} />,
    color: '#8e8e93',
    items: [{ label: t.uploads.title }, { label: t.uploads.deleteSelected }, { label: t.uploads.sorts.size! }],
  },
  {
    id: 'database',
    group: 'app',
    label: t.database.title,
    hint: t.database.hint,
    icon: <Database size={18} />,
    color: '#64748b',
    items: [{ label: t.database.download }, { label: t.database.restore }],
  },
  {
    id: 'labels',
    group: 'app',
    label: t.admin.tabLabels,
    hint: t.admin.hintLabels,
    icon: <Type size={18} />,
    color: '#a2845e',
    items: [{ label: t.admin.labelsSearch }, { label: t.admin.labelsResetAll }],
  },
];

const NARROW = '(max-width: 767px)';

function useNarrow() {
  const [narrow, setNarrow] = useState(() => matchMedia(NARROW).matches);
  useEffect(() => {
    const m = matchMedia(NARROW);
    const on = () => setNarrow(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return narrow;
}

const RECENT_KEY = 'admin-recent';

function readRecent(): AdminTab[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

function pushRecent(id: AdminTab) {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify([id, ...readRecent().filter((x) => x !== id)].slice(0, 4)));
  } catch {
    /* private mode */
  }
}

/** Scroll to a block inside the section once it has loaded, and flash it. */
function revealAnchor(anchor: string) {
  let tries = 0;
  const tick = () => {
    const el = document.querySelector<HTMLElement>(`.admin-body [data-anchor="${anchor}"]`);
    if (!el) {
      if (++tries < 30) setTimeout(tick, 100);
      return;
    }
    el.scrollIntoView({ block: 'start', behavior: 'smooth' });
    el.classList.remove('admin-flash');
    void el.offsetWidth;
    el.classList.add('admin-flash');
  };
  tick();
}

const norm = (s: string) => s.toLowerCase().replace(/ё/g, 'е');

interface SearchHit {
  section: Section;
  /** the matched item, when the section itself did not match */
  item?: SectionItem;
}

function searchSections(list: Section[], q: string): SearchHit[] {
  const words = norm(q).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const has = (text: string) => words.every((w) => norm(text).includes(w));
  const hits: SearchHit[] = [];
  for (const s of list) {
    if (has(`${s.label} ${s.hint}`)) {
      hits.push({ section: s });
      continue;
    }
    const seen = new Set<string>();
    for (const item of s.items) {
      if (!has(item.label) || seen.has(item.label)) continue;
      seen.add(item.label);
      hits.push({ section: s, item });
    }
  }
  return hits;
}

function canSeeAdminSection(me: MeDTO | null, id: AdminTab): boolean {
  if (!me?.isAdmin) return false;
  switch (id) {
    case 'stats':
      return hasAdminPermission(me, 'stats');
    case 'notifications':
      return hasAdminPermission(me, 'notifications');
    case 'users':
      return hasAdminPermission(me, 'users') || hasAdminPermission(me, 'gifts');
    case 'admins':
      return hasAdminPermission(me, 'manageAdmins');
    case 'badges':
      return hasAdminPermission(me, 'badges');
    case 'autopost':
    case 'chats':
      return hasAdminPermission(me, 'chats');
    case 'groups':
      return hasAdminPermission(me, 'groups') || hasAdminPermission(me, 'supergroup');
    case 'bots':
      return hasAdminPermission(me, 'bots');
    case 'games':
      return hasAdminPermission(me, 'games');
    case 'bank':
      return hasAdminPermission(me, 'bank');
    case 'gifts':
      return hasAdminPermission(me, 'gifts');
    case 'database':
      return me.isSuperAdmin && !me.impersonator;
    case 'premium':
      return hasAdminPermission(me, 'users') || hasAdminPermission(me, 'bank');
    case 'payments':
      return hasAdminPermission(me, 'bank') || hasAdminPermission(me, 'settings');
    case 'messages':
      return hasAdminPermission(me, 'notifications') || hasAdminPermission(me, 'settings');
    case 'brand':
    case 'access':
    case 'features':
    case 'uploads':
    case 'labels':
      return hasAdminPermission(me, 'settings');
  }
}

export default function AdminPanel() {
  const me = useStore((s) => s.me);
  const target = useStore((s) => s.adminTarget);
  const [tab, setTab] = useState<AdminTab | undefined>(target.tab);
  const [q, setQ] = useState('');
  const [recent, setRecent] = useState(readRecent);
  const narrow = useNarrow();
  const adminTopups = useSupport((x) => x.adminTopups);
  const list = useMemo(
    () => sections().filter((s) => canSeeAdminSection(me, s.id)),
    [me],
  );
  useEffect(() => setTab(target.tab), [target]);

  const fallbackTab = list[0]?.id;
  // on a phone the section list is its own screen: "back" returns to it
  const home = narrow && (!tab || !list.some((s) => s.id === tab));
  const shown: AdminTab | undefined = tab && list.some((s) => s.id === tab) ? tab : fallbackTab;
  const current = list.find((s) => s.id === shown) ?? list[0];
  const swipeRoot = useRef<HTMLDivElement>(null);
  useSwipeBack(swipeRoot, () => {
    if (!home) setTab(undefined);
    else ui.setAdminOpen(false);
  }, narrow, false, tab ?? 'home');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // a dialog on top of the panel closes first
      if (e.key !== 'Escape' || document.querySelector('.modal-backdrop')) return;
      if (matchMedia(NARROW).matches && tab) setTab(undefined);
      else ui.setAdminOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tab]);

  function open(id: AdminTab, anchor?: string) {
    setTab(id);
    pushRecent(id);
    setRecent(readRecent());
    if (anchor) revealAnchor(anchor);
  }

  const hits = useMemo(() => searchSections(list, q), [list, q]);
  const groups = groupLabels();
  // what waits for the admin: payment checks in "ТимбаКоины" (the tickets are in the chats, in the folder «Поддержка»)
  const waiting: Partial<Record<AdminTab, number>> = hasAdminPermission(me, 'bank') ? { bank: adminTopups } : {};
  useEffect(() => refreshSupportBadge(), []);
  const row = (s: Section, key: string, sub?: string, anchor?: string) => (
    <button key={key} className={`admin-nav-row${!q && s.id === shown && !home ? ' on' : ''}`} onClick={() => open(s.id, anchor)}>
      <span className="admin-nav-icon" style={{ background: s.color, ['--icon-color' as string]: s.color }}>
        {s.icon}
      </span>
      <span className="admin-nav-text">
        <b>{sub ?? s.label}</b>
        <small>{sub ? s.label : s.hint}</small>
      </span>
      {!sub && !!waiting[s.id] && <span className="badge">{waiting[s.id]}</span>}
      <ChevronRight size={18} className="admin-nav-chevron" />
    </button>
  );
  const recentSections = recent.map((id) => list.find((s) => s.id === id)).filter((s): s is Section => !!s);

  return createPortal(
    <div className="admin-overlay" onMouseDown={(e) => e.target === e.currentTarget && ui.setAdminOpen(false)}>
      <div ref={swipeRoot} className={`admin${home ? ' home' : ''}`}>
        <div className="admin-head">
          {narrow && !home ? (
            <button className="icon-btn" onClick={() => setTab(undefined)} aria-label={t.common.back}>
              <ArrowLeft size={22} />
            </button>
          ) : (
            <ShieldCheck size={24} className="accent" />
          )}
          <h2>{narrow && !home && current ? current.label : t.admin.title}</h2>
          <button className="icon-btn" onClick={() => ui.setAdminOpen(false)} aria-label={t.common.close}>
            <X size={22} />
          </button>
        </div>
        <div className="admin-main">
          <nav className={`admin-tabs scroll${q ? ' searching' : ''}`}>
            <div className="search-box inline admin-nav-search">
              <Search size={18} />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t.admin.navSearch} />
              {q && (
                <button className="icon-btn" onClick={() => setQ('')} aria-label={t.common.close}>
                  <X size={16} />
                </button>
              )}
            </div>
            {q ? (
              <div className="admin-nav-group">
                {hits.map((h, i) => row(h.section, `${h.section.id}-${i}`, h.item?.label, h.item?.anchor))}
                {!hits.length && <div className="list-hint">{t.admin.navNothing}</div>}
              </div>
            ) : (
              <>
                {narrow && recentSections.length > 0 && (
                  <div className="admin-recent">
                    <div className="settings-caption">{t.admin.navRecent}</div>
                    <div className="pill-row">
                      {recentSections.map((s) => (
                        <button key={s.id} className="pill" onClick={() => open(s.id)}>
                          {s.icon}
                          {s.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {(Object.keys(groups) as NavGroup[]).map((g) => {
                  const groupItems = list.filter((s) => s.group === g);
                  if (!groupItems.length) return null;
                  return (
                    <div key={g} className="admin-nav-group">
                      <div className="settings-caption">{groups[g]}</div>
                      {groupItems.map((s) => row(s, s.id))}
                    </div>
                  );
                })}
              </>
            )}
          </nav>
          {!home && current && (
            <div className={`admin-body${current.flush ? ' flush' : ' scroll'}`}>
              {shown === 'stats' && <StatsTab />}
              {shown === 'notifications' && <AdminNotificationCenter />}
              {shown === 'users' && <UsersTab />}
              {shown === 'admins' && <AdminRoles />}
              {shown === 'autopost' && <AdminAutopost />}
              {shown === 'chats' && (
                <ChatsTab
                  key={target.userId ?? 0}
                  userFilter={target.userId ? { id: target.userId, username: target.username ?? '' } : null}
                />
              )}
              {shown === 'groups' && <GroupsTab />}
              {shown === 'bank' && <AdminBank />}
              {shown === 'gifts' && <AdminGifts />}
              {shown === 'premium' && <AdminPremium />}
              {shown === 'badges' && <AdminBadges />}
              {shown === 'labels' && <AdminLabels />}
              {shown === 'uploads' && <AdminUploads />}
              {shown === 'database' && <AdminDatabase />}
              {shown === 'bots' && <AdminBots />}
              {shown === 'games' && (
                <AdminGames
                  key={target.userId ?? 0}
                  userFilter={target.tab === 'games' && target.userId ? { id: target.userId, name: target.username ?? '' } : null}
                />
              )}
              {(shown === 'payments' || shown === 'brand' || shown === 'access' || shown === 'features' || shown === 'messages') && (
                <SystemTab key={shown} part={shown} />
              )}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

function useDebounced<T>(value: T, ms = 250) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setV(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return v;
}

// ---------- overview ----------

function StatsTab() {
  const me = useStore((s) => s.me);
  const canInspectUser =
    hasAdminPermission(me, 'users') ||
    hasAdminPermission(me, 'badges') ||
    hasAdminPermission(me, 'bank') ||
    hasAdminPermission(me, 'manageAdmins');
  const [s, setS] = useState<AdminStats | null>(null);
  const [manage, setManage] = useState<number | null>(null);
  const load = () => get<AdminStats>('/api/admin/stats').then(setS).catch(toastError);
  useEffect(() => {
    void load();
  }, []);
  if (!s) return <Spinner />;
  const cards: [string, string | number][] = [
    [t.admin.statUsers, s.users],
    [t.admin.statOnline, s.online],
    [t.admin.statNewUsers, s.newUsersWeek],
    [t.admin.statMessagesDay, s.messagesDay],
    [t.admin.statMessages, s.messages],
    [t.admin.statPrivate, s.privateChats],
    [t.admin.statGroups, s.groups],
    [t.admin.statChannels, s.channels],
    [t.admin.statSessions, s.sessions],
    [t.admin.statBanned, s.bannedUsers],
    [t.admin.statFiles, s.files],
    [t.admin.statStorage, fileSize(s.filesBytes)],
  ];
  const max = Math.max(1, ...s.messagesByDay.map((d) => d.count));
  return (
    <div className="admin-stats">
      <div className="admin-toolbar">
        <div className="settings-caption">{t.admin.tabStats}</div>
        <button className="icon-btn" onClick={() => void load()} title={t.admin.refresh}>
          <RefreshCw size={18} />
        </button>
      </div>
      <div className="stat-grid">
        {cards.map(([label, value]) => (
          <div key={label} className="stat-card">
            <b>{value}</b>
            <span>{label}</span>
          </div>
        ))}
      </div>
      <div className="admin-card">
        <div className="settings-caption">{t.admin.chartTitle}</div>
        <div className="bar-chart">
          {s.messagesByDay.map((d) => (
            <div key={d.day} className="bar-col" title={`${d.day}: ${d.count}`}>
              <small>{d.count || ''}</small>
              <i style={{ height: `${Math.max(2, (d.count / max) * 100)}%` }} />
              <span>{d.day.slice(8)}</span>
            </div>
          ))}
        </div>
      </div>
      {s.topSenders.length > 0 && (
        <div className="admin-card">
          <div className="settings-caption">{t.admin.topSenders}</div>
          {s.topSenders.map(({ user, count }) => (
            <button
              key={user.id}
              className={`admin-row${canInspectUser ? ' clickable' : ''}`}
              disabled={!canInspectUser}
              onClick={() => canInspectUser && setManage(user.id)}
            >
              <Avatar id={user.id} name={fullName(user)} fileId={user.avatarFileId} size={36} online={user.online} />
              <div className="admin-row-body">
                <b><UserName user={user} /></b>
                <small>@{user.username}</small>
              </div>
              <span className="muted-text">{t.admin.msgCount(count)}</span>
            </button>
          ))}
        </div>
      )}
      {manage && <AdminUserModal userId={manage} onClose={() => setManage(null)} />}
    </div>
  );
}

// ---------- users ----------

type UserFilter = 'all' | 'online' | 'banned' | 'new';

function UsersTab() {
  const canManageUsers = useStore(s => hasAdminPermission(s.me, 'users'));
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<UserFilter>('all');
  const [list, setList] = useState<AdminUserDTO[] | null>(null);
  const [manage, setManage] = useState<number | null>(null);
  const [devicesOpen, setDevicesOpen] = useState(false);
  const query = useDebounced(q);
  const navigate = useNavigate();

  const load = () =>
    get<AdminUserDTO[]>(`/api/admin/users?q=${encodeURIComponent(query)}&filter=${filter}`).then(setList).catch(toastError);
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, filter]);

  const filters: [UserFilter, string][] = [
    ['all', t.admin.filterAll],
    ['online', t.admin.filterOnline],
    ['banned', t.admin.filterBanned],
    ['new', t.admin.filterNew],
  ];

  const renderUser = (u: AdminUserDTO) => (
    <div key={u.id} className={`admin-row clickable${u.isBanned ? ' banned' : ''}`} onClick={() => setManage(u.id)}>
      <Avatar id={u.id} name={fullName(u)} fileId={u.avatarFileId} size={42} online={u.online} />
      <div className="admin-row-body">
        <b><UserName user={u} /></b>
        <small>
          @{u.username} · {u.isBanned ? t.admin.bannedLabel(u.banReason) : lastSeen(u)}
        </small>
      </div>
      <div className="admin-actions" onClick={(e) => e.stopPropagation()}>
        <button
          className="icon-btn"
          title={t.admin.write}
          onClick={async () => {
            try {
              const c = await post<ChatDTO>('/api/chats/private', { userId: u.id });
              upsertChat(c);
              ui.setAdminOpen(false);
              navigate(`/c/${c.id}`);
            } catch (e) {
              toastError(e);
            }
          }}
        >
          <MessageCircle size={18} />
        </button>
        <button className="icon-btn" title={t.admin.manage} onClick={() => setManage(u.id)}>
          <ChevronRight size={20} />
        </button>
      </div>
    </div>
  );

  return (
    <>
      <div className="search-box inline">
        <Search size={18} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t.admin.searchUsers} />
      </div>
      <div className="pill-row">
        {filters.map(([id, label]) => (
          <button key={id} className={`pill${filter === id ? ' on' : ''}`} onClick={() => setFilter(id)}>
            {label}
          </button>
        ))}
        {canManageUsers && <button className="pill" onClick={() => setDevicesOpen(true)}>
          {t.admin.bannedDevices}
        </button>}
      </div>
      {devicesOpen && <BannedDevicesModal onClose={() => setDevicesOpen(false)} />}
      {!list && <Spinner />}
      <div className="admin-list">
        {list?.filter((u) => !u.isBot).map(renderUser)}
        {list && list.some((u) => u.isBot) && <div className="list-section">{t.admin.botsSection}</div>}
        {list?.filter((u) => u.isBot).map(renderUser)}
        {list && !list.length && <div className="list-hint">{t.common.nobodyFound}</div>}
      </div>
      {manage && <AdminUserModal userId={manage} onClose={() => setManage(null)} onChanged={() => void load()} />}
    </>
  );
}

// ---------- private chats ----------

function chatName(c: AdminChatDTO) {
  if (c.members.length < 2) return c.members[0] ? `${fullName(c.members[0])} · ${t.admin.savedChat}` : t.admin.deletedUser;
  return c.members.map(fullName).join(' ↔ ');
}

function ChatsTab({ userFilter }: { userFilter: { id: number; username: string } | null }) {
  const [q, setQ] = useState('');
  const [filterUser, setFilterUser] = useState(userFilter);
  const [list, setList] = useState<AdminChatDTO[] | null>(null);
  const [open, setOpen] = useState<AdminChatDTO | null>(null);
  const query = useDebounced(q);

  const load = () =>
    get<AdminChatDTO[]>(`/api/admin/chats?q=${encodeURIComponent(query)}${filterUser ? `&userId=${filterUser.id}` : ''}`)
      .then(setList)
      .catch(toastError);
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, filterUser]);

  if (open) {
    return (
      <ChatReader
        chat={open}
        onBack={() => {
          setOpen(null);
          void load();
        }}
      />
    );
  }
  return (
    <div className="admin-pad scroll">
      <div className="search-box inline">
        <Search size={18} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t.admin.searchChats} />
      </div>
      {filterUser && (
        <div className="pill-row">
          <button className="pill on" onClick={() => setFilterUser(null)}>
            {t.admin.chatsOf(filterUser.username)} <X size={14} />
          </button>
        </div>
      )}
      {!list && <Spinner />}
      <div className="admin-list">
        {list?.map((c) => (
          <button key={c.id} className="admin-row clickable" onClick={() => setOpen(c)}>
            <div className="avatar-pair">
              {c.members.slice(0, 2).map((u) => (
                <Avatar key={u.id} id={u.id} name={fullName(u)} fileId={u.avatarFileId} size={c.members.length > 1 ? 34 : 42} />
              ))}
            </div>
            <div className="admin-row-body">
              <b>{chatName(c)}</b>
              <small>
                {c.lastMessage
                  ? `${c.lastMessage.sender ? `${fullName(c.lastMessage.sender)}: ` : ''}${messagePreview(c.lastMessage)}`
                  : t.admin.emptyChat}
              </small>
            </div>
            <div className="admin-row-meta">
              <small>{chatListTime(c.lastActivityAt)}</small>
              <small>{t.admin.msgCount(c.messageCount)}</small>
            </div>
          </button>
        ))}
        {list && !list.length && <div className="list-hint">{t.admin.noChats}</div>}
      </div>
    </div>
  );
}

function ChatReader({ chat, onBack }: { chat: AdminChatDTO; onBack: () => void }) {
  const [items, setItems] = useState<MessageDTO[] | null>(null);
  const [hasMore, setHasMore] = useState(true);
  const [as, setAs] = useState<UserDTO | undefined>(chat.members[0]);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<MessageDTO | null>(null);
  const [manage, setManage] = useState<number | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const itemsRef = useRef<MessageDTO[] | null>(null);
  itemsRef.current = items;
  const left = chat.members[0]?.id;

  const toBottom = () => requestAnimationFrame(() => scroller.current?.scrollTo({ top: scroller.current.scrollHeight }));

  useEffect(() => {
    get<MessageDTO[]>(`/api/admin/chats/${chat.id}/messages`)
      .then((list) => {
        setItems(list);
        setHasMore(list.length >= 50);
        toBottom();
      })
      .catch(toastError);
  }, [chat.id]);

  // new messages arrive by polling: the reader works for chats the admin is not in
  useEffect(() => {
    const timer = setInterval(async () => {
      if (!itemsRef.current) return;
      const last = itemsRef.current.at(-1)?.id;
      try {
        const fresh = await get<MessageDTO[]>(`/api/admin/chats/${chat.id}/messages${last ? `?after=${last}` : ''}`);
        if (!fresh.length) return;
        const el = scroller.current;
        const atBottom = !el || el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        setItems((cur) => {
          const known = new Set((cur ?? []).map((m) => m.id));
          return [...(cur ?? []), ...fresh.filter((m) => !known.has(m.id))];
        });
        if (atBottom) toBottom();
      } catch {
        /* retry on the next tick */
      }
    }, 4000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chat.id]);

  async function loadOlder() {
    const first = items?.[0]?.id;
    if (!first) return;
    const el = scroller.current;
    const prevHeight = el?.scrollHeight ?? 0;
    try {
      const older = await get<MessageDTO[]>(`/api/admin/chats/${chat.id}/messages?before=${first}`);
      setHasMore(older.length >= 50);
      setItems((cur) => [...older, ...(cur ?? [])]);
      requestAnimationFrame(() => el && (el.scrollTop = el.scrollHeight - prevHeight));
    } catch (e) {
      toastError(e);
    }
  }

  async function send() {
    const body = text.trim();
    if (!body || !as || sending) return;
    setSending(true);
    try {
      const m = await post<MessageDTO>(`/api/admin/chats/${chat.id}/messages`, { asUserId: as.id, text: body });
      setItems((cur) => (cur?.some((x) => x.id === m.id) ? cur : [...(cur ?? []), m]));
      setText('');
      toBottom();
    } catch (e) {
      toastError(e);
    } finally {
      setSending(false);
    }
  }

  async function remove(m: MessageDTO) {
    try {
      await post('/api/admin/messages/delete', { ids: [m.id] });
      setItems((cur) => cur?.filter((x) => x.id !== m.id) ?? cur);
    } catch (e) {
      toastError(e);
    }
  }

  let prevDay = '';
  return (
    <div className="admin-reader">
      <div className="admin-reader-head">
        <button className="icon-btn" onClick={onBack} aria-label={t.common.back}>
          <ArrowLeft size={22} />
        </button>
        <div className="admin-reader-people">
          {chat.members.map((u, i) => (
            <button key={u.id} className="reader-person" onClick={() => setManage(u.id)} title={t.admin.manage}>
              {i > 0 && <span className="muted-text">↔</span>}
              <Avatar id={u.id} name={fullName(u)} fileId={u.avatarFileId} size={30} online={u.online} />
              <span>
                <UserName user={u} />
              </span>
            </button>
          ))}
        </div>
      </div>

      <div className="admin-reader-feed scroll" ref={scroller}>
        {!items && <Spinner />}
        {items && hasMore && items.length > 0 && (
          <button className="btn small load-older" onClick={() => void loadOlder()}>
            {t.admin.loadOlder}
          </button>
        )}
        {items && !items.length && <div className="list-hint">{t.admin.emptyChat}</div>}
        {items?.map((m) => {
          const day = dayLabel(m.createdAt);
          const showDay = day !== prevDay;
          prevDay = day;
          return (
            <div key={m.id}>
              {showDay && <div className="reader-day">{day}</div>}
              {m.kind === 'service' ? (
                <div className="reader-service">{m.text}</div>
              ) : (
                <div className={`reader-msg${m.senderId === left || chat.members.length < 2 ? '' : ' right'}`}>
                  <div className="reader-bubble">
                    <b style={{ color: m.senderId ? nameColor(m.senderId) : undefined }}>
                      {m.sender ? <UserName user={m.sender} /> : t.admin.deletedUser}
                    </b>
                    {m.forwardedFrom && <small className="muted-text">{t.admin.forwarded(m.forwardedFrom.name)}</small>}
                    {m.replyTo && (
                      <div className="reader-reply">
                        <b>{m.replyTo.senderName}</b>
                        <span>{m.replyTo.text || t.admin.attachment}</span>
                      </div>
                    )}
                    {m.attachments.length > 0 && (
                      <div className="reader-atts">
                        {m.attachments.map((a) =>
                          a.kind === 'photo' || (a.kind === 'video' && a.hasThumb) ? (
                            <a key={a.id} href={fileUrl(a.id)} target="_blank" rel="noreferrer">
                              <img src={fileUrl(a.id, { thumb: true })} alt="" />
                            </a>
                          ) : (
                            <a key={a.id} className="reader-file" href={fileUrl(a.id, { download: true })} target="_blank" rel="noreferrer">
                              <FileText size={16} /> {a.kind === 'file' ? a.name : messagePreview({ ...m, text: '', attachments: [a] })}
                            </a>
                          ),
                        )}
                      </div>
                    )}
                    {m.poll && <div className="pre-wrap">📊 {m.poll.question}</div>}
                    {m.text && <div className="pre-wrap">{m.text}</div>}
                    <small className="reader-time">
                      {m.editedAt ? `${t.admin.edited} ` : ''}
                      {timeHM(m.createdAt)}
                    </small>
                  </div>
                  <button className="icon-btn reader-del" title={t.admin.deleteMsg} onClick={() => setConfirmDelete(m)}>
                    <Trash2 size={16} />
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {chat.members.length > 0 && (
        <div className="admin-reader-foot">
          <div className="send-as">
            <span className="muted-text">{t.admin.sendAs}:</span>
            {chat.members.map((u) => (
              <button key={u.id} className={`pill${as?.id === u.id ? ' on' : ''}`} onClick={() => setAs(u)}>
                <Avatar id={u.id} name={fullName(u)} fileId={u.avatarFileId} size={20} />@{u.username}
              </button>
            ))}
          </div>
          <div className="reader-compose">
            <textarea
              rows={1}
              value={text}
              maxLength={4096}
              placeholder={as ? t.admin.messagePlaceholder(as.username) : ''}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void send();
                }
              }}
            />
            <button className="icon-btn accent" disabled={!text.trim() || sending} onClick={() => void send()}>
              <Send size={20} />
            </button>
          </div>
        </div>
      )}

      {confirmDelete && (
        <Confirm
          title={t.admin.deleteMsg}
          text={t.admin.deleteMsgConfirm}
          confirmLabel={t.common.delete}
          danger
          onClose={() => setConfirmDelete(null)}
          onConfirm={() => void remove(confirmDelete)}
        />
      )}
      {manage && <AdminUserModal userId={manage} onClose={() => setManage(null)} />}
    </div>
  );
}

// ---------- groups & channels ----------

function GroupsTab() {
  const [q, setQ] = useState('');
  const [list, setList] = useState<AdminGroupDTO[] | null>(null);
  const [remove, setRemove] = useState<AdminGroupDTO | null>(null);
  const [boost, setBoost] = useState<AdminGroupDTO | null>(null);
  const query = useDebounced(q);
  const navigate = useNavigate();
  const load = () => get<AdminGroupDTO[]>(`/api/admin/groups?q=${encodeURIComponent(query)}`).then(setList).catch(toastError);
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);
  return (
    <>
      <div className="search-box inline">
        <Search size={18} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t.admin.searchGroups} />
      </div>
      <p className="muted-text small">{t.admin.groupsHint}</p>
      {!list && <Spinner />}
      <div className="admin-list">
        {list?.map((g) => (
          <div key={g.id} className="admin-row">
            <Avatar id={g.id} name={g.title} fileId={g.avatarFileId} size={42} />
            <div className="admin-row-body">
              <b className="row-title">
                {g.type === 'channel' && <Megaphone size={14} className="title-icon" />}
                {g.title}
              </b>
              <small>
                {g.isPublic
                  ? `${g.type === 'channel' ? `${t.admin.channelPublic} ` : ''}@${g.publicUsername}`
                  : g.type === 'channel'
                    ? t.admin.channelPrivate
                    : t.admin.groupPrivate}{' '}
                · {t.admin.groupStats(g.memberCount, g.messageCount)}
                {g.owner ? t.admin.groupOwner(g.owner.username) : ''}
                {g.boostSubscribers > 0 ? t.admin.boostBadge(g.boostSubscribers) : ''}
              </small>
            </div>
            <div className="admin-actions">
              <button
                className="btn small"
                onClick={async () => {
                  try {
                    upsertChat(await get<ChatDTO>(`/api/chats/${g.id}`));
                    ui.setAdminOpen(false);
                    navigate(`/c/${g.id}`);
                  } catch (e) {
                    toastError(e);
                  }
                }}
              >
                {t.admin.open}
              </button>
              {g.type === 'channel' && (
                <button className="icon-btn" title={t.admin.boostTitle} onClick={() => setBoost(g)}>
                  <TrendingUp size={18} />
                </button>
              )}
              <button className="icon-btn danger" title={t.common.delete} onClick={() => setRemove(g)}>
                <Trash2 size={18} />
              </button>
            </div>
          </div>
        ))}
        {list && !list.length && <div className="list-hint">{t.admin.noGroups}</div>}
      </div>
      {boost && (
        <BoostModal
          chatId={boost.id}
          memberCount={boost.memberCount}
          boost={boost.boostSubscribers}
          onClose={() => setBoost(null)}
          onDone={() => void load()}
        />
      )}
      {remove && (
        <Confirm
          title={t.admin.deleteGroupTitle(remove.title)}
          text={t.admin.deleteGroupText}
          confirmLabel={t.common.delete}
          danger
          onClose={() => setRemove(null)}
          onConfirm={() =>
            post(`/api/admin/groups/${remove.id}/delete`)
              .then(() => {
                toast(t.admin.groupDeleted);
                void load();
              })
              .catch(toastError)
          }
        />
      )}
    </>
  );
}

// ---------- messenger settings ----------

type Patch = Partial<AppStatus> & { forceReload?: boolean };

type SystemPart = 'payments' | 'brand' | 'access' | 'features' | 'messages';

function DeviceAccessList() {
  const [devices, setDevices] = useState<DeviceAccessDTO[]>([]);
  const [busy, setBusy] = useState(true);
  const [loaded, setLoaded] = useState(false);

  async function refresh(approve?: number) {
    setBusy(true);
    try {
      if (approve !== undefined) await post(`/api/admin/device-access/${approve}/approve`);
      setDevices(await get<DeviceAccessDTO[]>('/api/admin/device-access'));
      setLoaded(true);
    } catch (error) {
      toastError(error);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => { void refresh(); }, []);

  return (
    <>
      <div className="settings-caption">{t.admin.deviceAccess}</div>
      <div className="settings-group">
        <div className="settings-row">
          <small className="muted-text">{t.admin.deviceAccessHint}</small>
          <button className="btn small" disabled={busy} onClick={() => void refresh()}>{t.admin.deviceAccessRefresh}</button>
        </div>
        {busy && !loaded && <Spinner />}
        {loaded && !devices.some(d => d.approvedAt === null) && <small className="muted-text">{t.admin.deviceAccessEmpty}</small>}
        {devices.map(device => (
          <div className="settings-row" key={device.id}>
            <div style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
              <div>{device.ip} · {new Date(device.requestedAt).toLocaleString(t.locale)}</div>
              <small className="muted-text">{device.userAgent}</small>
            </div>
            {device.approvedAt === null ? (
              <button className="btn small" disabled={busy} onClick={() => void refresh(device.id)}>{t.admin.deviceAccessApprove}</button>
            ) : <small className="muted-text">{t.admin.deviceAccessApproved}</small>}
          </div>
        ))}
      </div>
    </>
  );
}

function SystemTab({ part }: { part: SystemPart }) {
  const [s, setS] = useState<AppStatus | null>(null);
  const [message, setMessage] = useState('');
  const [maxMb, setMaxMb] = useState(100);
  const [appName, setAppName] = useState('');
  const [version, setVersion] = useState('');
  const [announcement, setAnnouncement] = useState('');
  const [donateUrl, setDonateUrl] = useState('');
  const [topupUrl, setTopupUrl] = useState('');
  const [premiumUrl, setPremiumUrl] = useState('');
  const [premiumPrice, setPremiumPrice] = useState('');
  const [broadcast, setBroadcast] = useState('');
  const [confirm, setConfirm] = useState<'maintenance' | 'reload' | 'broadcast' | null>(null);
  const [savingRegistration, setSavingRegistration] = useState(false);

  useEffect(() => {
    get<AppStatus>('/api/admin/settings')
      .then((st) => {
        setS(st);
        setMessage(st.maintenanceMessage);
        setMaxMb(st.maxUploadMb);
        setAppName(st.appName);
        setVersion(st.version);
        setAnnouncement(st.announcement);
        setDonateUrl(st.donateUrl);
        setTopupUrl(st.topupUrl);
        setPremiumUrl(st.premiumUrl);
        setPremiumPrice(String(st.premiumPrice));
      })
      .catch(toastError);
  }, []);

  async function save(patch: Patch, done = t.common.saved) {
    try {
      const st = await put<AppStatus>('/api/admin/settings', patch);
      setS(st);
      useStore.setState({ status: st });
      if (patch.registrationOpen === false) getSocket()?.disconnect().connect();
      toast(done);
    } catch (e) {
      toastError(e);
    }
  }

  const logoInput = useRef<HTMLInputElement>(null);

  async function uploadLogo(file: File) {
    const fd = new FormData();
    fd.append('file', file, file.name);
    try {
      const res = await fetch(`${API_BASE}/api/admin/logo`, { method: 'POST', credentials: 'include', body: fd });
      const body = (await res.json()) as AppStatus & { message?: string };
      if (!res.ok) throw new Error(body.message ?? t.common.error);
      setS(body);
      useStore.setState({ status: body });
      toast(t.admin.logoDone);
    } catch (e) {
      toastError(e);
    }
  }

  async function resetLogo() {
    try {
      const st = await del<AppStatus>('/api/admin/logo');
      setS(st);
      useStore.setState({ status: st });
    } catch (e) {
      toastError(e);
    }
  }

  async function sendBroadcast() {
    try {
      const r = await post<{ sent: number }>('/api/admin/broadcast', { text: broadcast });
      toast(t.admin.broadcastDone(r.sent));
      setBroadcast('');
    } catch (e) {
      toastError(e);
    }
  }

  if (!s) return <Spinner />;
  return (
    <div className="system-tab">
      {part === 'brand' && (
        <>
          <div className="settings-caption" data-anchor="name">{t.admin.sectionBrand}</div>
          <div className="settings-group">
            <div className="field-row">
              <label className="field">
                <span>{t.admin.appName}</span>
                <input value={appName} onChange={(e) => setAppName(e.target.value)} maxLength={32} />
              </label>
              <label className="field">
                <span>{t.admin.version}</span>
                <input value={version} onChange={(e) => setVersion(e.target.value)} maxLength={32} />
              </label>
            </div>
            <small className="muted-text">{t.admin.versionHint}</small>
            <div className="row gap">
              <button
                className="btn small"
                disabled={!appName.trim() || !version.trim() || (appName === s.appName && version === s.version)}
                onClick={() => save({ appName, version })}
              >
                {t.common.save}
              </button>
              <button className="btn small danger-outline" onClick={() => setConfirm('reload')}>
                <RefreshCw size={14} /> {t.admin.forceReload}
              </button>
            </div>
          </div>

          <div className="settings-caption" data-anchor="logo">{t.admin.sectionLogo}</div>
          <div className="settings-group logo-group">
            <div className="logo-row">
              <img src={themedLogoUrl(s)} alt="" className="logo-preview" />
              <div className="logo-actions">
                <button className="btn small" onClick={() => logoInput.current?.click()}>
                  {t.admin.logoUpload}
                </button>
                {s.logoVersion > 0 && (
                  <button className="btn small text danger" onClick={() => void resetLogo()}>
                    {t.admin.logoReset}
                  </button>
                )}
              </div>
            </div>
            <small className="muted-text">{t.admin.logoHint}</small>
            <input
              ref={logoInput}
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void uploadLogo(f);
              }}
            />
          </div>
        </>
      )}

      {part === 'payments' && (
        <>
          <div className="settings-caption" data-anchor="premium">{t.premium.title}</div>
          <div className="settings-group">
            <label className="field">
              <span>{t.admin.premiumUrl}</span>
              <input value={premiumUrl} onChange={(e) => setPremiumUrl(e.target.value)} placeholder="https://…" maxLength={500} inputMode="url" />
            </label>
            <label className="field">
              <span>{t.admin.premiumPrice}</span>
              <input
                value={premiumPrice}
                onChange={(e) => setPremiumPrice(e.target.value.replace(/\D/g, '').slice(0, 6))}
                inputMode="numeric"
              />
            </label>
            <small className="muted-text">{t.admin.premiumHint}</small>
            <div className="row gap">
              <button
                className="btn small"
                disabled={(premiumUrl.trim() === s.premiumUrl && Number(premiumPrice) === s.premiumPrice) || !Number(premiumPrice)}
                onClick={() => save({ premiumUrl: premiumUrl.trim(), premiumPrice: Number(premiumPrice) })}
              >
                {t.common.save}
              </button>
            </div>
          </div>

          <div className="settings-caption" data-anchor="donate">{t.admin.sectionDonate}</div>
          <div className="settings-group">
            <label className="field">
              <input value={donateUrl} onChange={(e) => setDonateUrl(e.target.value)} placeholder="https://yoomoney.ru/to/4100…" maxLength={300} inputMode="url" />
            </label>
            <small className="muted-text">{t.admin.donateHint}</small>
            <div className="row gap">
              <button className="btn small" disabled={donateUrl.trim() === s.donateUrl} onClick={() => save({ donateUrl: donateUrl.trim() })}>
                {t.common.save}
              </button>
            </div>
          </div>

          <div className="settings-caption" data-anchor="topup">{t.admin.sectionTopup}</div>
          <div className="settings-group">
            <label className="field">
              <input value={topupUrl} onChange={(e) => setTopupUrl(e.target.value)} placeholder="https://…" maxLength={500} inputMode="url" />
            </label>
            <small className="muted-text">{t.admin.topupHint}</small>
            <div className="row gap">
              <button className="btn small" disabled={topupUrl.trim() === s.topupUrl} onClick={() => save({ topupUrl: topupUrl.trim() })}>
                {t.common.save}
              </button>
            </div>
          </div>
        </>
      )}

      {part === 'messages' && (
        <>
          <div className="settings-caption" data-anchor="announcement">{t.admin.sectionAnnouncement}</div>
          <div className="settings-group">
            <label className="field">
              <textarea value={announcement} onChange={(e) => setAnnouncement(e.target.value)} rows={2} maxLength={500} />
            </label>
            <small className="muted-text">{t.admin.announcementHint}</small>
            <div className="row gap">
              <button className="btn small" disabled={announcement.trim() === s.announcement} onClick={() => save({ announcement })}>
                {t.admin.publish}
              </button>
              {s.announcement && (
                <button
                  className="btn small text danger"
                  onClick={() => {
                    setAnnouncement('');
                    void save({ announcement: '' });
                  }}
                >
                  {t.admin.remove}
                </button>
              )}
            </div>
          </div>

          <div className="settings-caption" data-anchor="broadcast">{t.admin.sectionBroadcast}</div>
          <div className="settings-group">
            <label className="field">
              <textarea
                value={broadcast}
                onChange={(e) => setBroadcast(e.target.value)}
                rows={3}
                maxLength={4096}
                placeholder={t.admin.broadcastPlaceholder}
              />
            </label>
            <small className="muted-text">{t.admin.broadcastHint}</small>
            <button className="btn small" disabled={!broadcast.trim()} onClick={() => setConfirm('broadcast')}>
              <Send size={14} /> {t.admin.broadcastSend}
            </button>
          </div>
        </>
      )}

      {part === 'access' && (
        <>
          <div className="settings-caption" data-anchor="maintenance">{t.admin.sectionAccess}</div>
          <div className={`settings-group${s.maintenance ? ' alert' : ''}`}>
            <div className="settings-row">
              <div>
                <div>
                  <b>{t.admin.maintenance}</b>
                </div>
                <small className="muted-text">{t.admin.maintenanceHint}</small>
              </div>
              <Toggle checked={s.maintenance} onChange={(v) => (v ? setConfirm('maintenance') : void save({ maintenance: false }))} />
            </div>
            <label className="field">
              <span>{t.admin.maintenanceMessage}</span>
              <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={2} maxLength={500} />
            </label>
            <button className="btn small" disabled={message === s.maintenanceMessage} onClick={() => save({ maintenanceMessage: message })}>
              {t.admin.saveMessage}
            </button>
          </div>
          <div className="settings-group" data-anchor="registration">
            <div className="settings-row">
              <div>
                <div>{t.admin.registrationOpen}</div>
                <small className="muted-text">{t.admin.registrationHint}</small>
              </div>
              <Toggle checked={s.registrationOpen} label={t.admin.registrationOpen} disabled={savingRegistration} onChange={async (v) => {
                setSavingRegistration(true);
                await save({ registrationOpen: v });
                setSavingRegistration(false);
              }} />
            </div>
          </div>
          {!s.registrationOpen && <DeviceAccessList />}
        </>
      )}

      {part === 'features' && (
        <>
          <div className="settings-caption" data-anchor="features">{t.admin.sectionFeatures}</div>
          <div className="settings-group">
            <div className="settings-row">
              <div>{t.admin.groupCreation}</div>
              <Toggle checked={s.groupCreation} onChange={(v) => save({ groupCreation: v })} />
            </div>
            <div className="settings-row">
              <div>{t.admin.channelCreation}</div>
              <Toggle checked={s.channelCreation} onChange={(v) => save({ channelCreation: v })} />
            </div>
            <div className="settings-row">
              <div>{t.admin.uploadsEnabled}</div>
              <Toggle checked={s.uploadsEnabled} onChange={(v) => save({ uploadsEnabled: v })} />
            </div>
            <small className="muted-text">{t.admin.featuresHint}</small>
            <label className="field" data-anchor="upload">
              <span>{t.admin.maxUpload}</span>
              <input type="number" min={1} max={4096} value={maxMb} onChange={(e) => setMaxMb(Number(e.target.value))} />
            </label>
            <button
              className="btn small"
              disabled={maxMb === s.maxUploadMb || maxMb < 1 || maxMb > 4096}
              onClick={() => save({ maxUploadMb: Math.round(maxMb) })}
            >
              {t.admin.apply}
            </button>
          </div>

          <div className="settings-caption" data-anchor="support">{t.admin.sectionSupport}</div>
          <div className="settings-group">
            <div className="settings-row">
              <div>
                <div>{t.admin.supportBot}</div>
                <small className="muted-text">{t.admin.supportBotHint}</small>
              </div>
              <Toggle checked={s.supportBot} onChange={(v) => void save({ supportBot: v })} />
            </div>
          </div>
        </>
      )}

      {confirm === 'maintenance' && (
        <Confirm
          title={t.admin.maintenanceConfirmTitle}
          text={t.admin.maintenanceConfirmText}
          confirmLabel={t.admin.maintenanceConfirm}
          danger
          onClose={() => setConfirm(null)}
          onConfirm={() => save({ maintenance: true, maintenanceMessage: message })}
        />
      )}
      {confirm === 'reload' && (
        <Confirm
          title={t.admin.forceReloadTitle}
          text={t.admin.forceReloadHint}
          confirmLabel={t.admin.forceReload}
          danger
          onClose={() => setConfirm(null)}
          onConfirm={() => save({ forceReload: true }, t.admin.forceReloadDone)}
        />
      )}
      {confirm === 'broadcast' && (
        <Confirm
          title={t.admin.broadcastTitle}
          text={broadcast}
          confirmLabel={t.admin.broadcastSend}
          onClose={() => setConfirm(null)}
          onConfirm={() => void sendBroadcast()}
        />
      )}
    </div>
  );
}
