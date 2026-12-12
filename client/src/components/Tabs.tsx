import type { CallLogEntry, ChatDTO, SearchResult, UserDTO } from '@timba/shared';
import { hasAdminPermission } from '@timba/shared';
import {
  FolderOpen,
  Info,
  LifeBuoy,
  Link2,
  MessageCircle,
  Phone,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  Plus,
  Search,
  Trash2,
  UserPlus,
  UserRound,
  Users,
  Video,
  X,
} from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { del, get, post } from '../lib/api';
import { startCall, useCall } from '../lib/call';
import { copyText } from '../lib/clipboard';
import { addContact, inviteFriends } from '../lib/contacts';
import { inFolder, isUnreadChat } from '../lib/folders';
import { fullName, lastSeen, timeHM } from '../lib/format';
import { joinGroupCall, useGroupCall } from '../lib/groupCall';
import { useNotificationsUnread } from '../lib/notifications';
import { usePvpWaiting } from '../lib/pvp';
import { useSupport, useSupportFolder, useSupportFolderBadge } from '../lib/support';
import { type SidebarView, toast, toastError, ui, upsertChat, useStore } from '../store';
import { t } from '../strings';
import { AccountsMenu, useOtherAccountsUnread } from './Accounts';
import { AddContactModal } from './AddContact';
import { NewCallLinkModal } from './GroupCallScreen';
import { Avatar, Confirm, Modal, Spinner, useLongPress } from './ui';
import { UserName } from './UserName';

/** The last tab is the profile: the person's own photo (or the letters of the name) instead of an icon, as in Telegram. */
function ProfileIcon({ me }: { me: { id: number; firstName: string; lastName: string; username: string; avatarFileId: string | null } | null }) {
  if (!me) return <UserRound size={26} />;
  return (
    <span className="tab-avatar" aria-hidden="true">
      <Avatar id={me.id} name={fullName(me)} fileId={me.avatarFileId} size={26} />
    </span>
  );
}

/** The four sections at the bottom of the sidebar, like Telegram on iPhone. */
export const ROOT_VIEWS: SidebarView[] = ['contacts', 'calls', 'chats', 'settings'];

/** Unread ТимбаКоины notifications (transfers, top-ups, Премиум). */
export const useBankUnread = () => useNotificationsUnread('bank');

/** The badge on "Профиль": support answers, ТимбаКоины news and, for the admin, the payments to check (the admin's tickets are in the chats). */
export function useSettingsBadge() {
  const bank = useBankUnread();
  const support = useSupport((s) => s.unread) + useNotificationsUnread('support');
  const topups = useSupport((s) => s.adminTopups);
  const hasSupportPerm = useStore((s) => hasAdminPermission(s.me, 'support'));
  const hasBankPerm = useStore((s) => hasAdminPermission(s.me, 'bank'));
  const accounts = useOtherAccountsUnread();
  const games = usePvpWaiting();
  return bank + (hasSupportPerm ? 0 : support) + (hasBankPerm ? topups : 0) + accounts + games;
}

/** Long press on "Профиль" switches the account, as in Telegram */
export function useAccountsPress() {
  const impersonating = useStore((s) => !!s.me?.impersonator);
  const [accountsMenu, setAccountsMenu] = useState<{ x: number; y: number } | null>(null);
  const press = useLongPress((x, y) => !impersonating && setAccountsMenu({ x: Math.min(x, window.innerWidth - 250), y: y - 12 }));
  const menu = accountsMenu && <AccountsMenu x={accountsMenu.x} y={accountsMenu.y} onClose={() => setAccountsMenu(null)} />;
  return { press, menu };
}

const countBadge = (n: number) => (n > 99 ? '99+' : n);

export function TabBar() {
  const island = useRef<HTMLElement>(null);
  // Translated labels and larger fonts can change the height of the floating bar.
  useLayoutEffect(() => {
    const bar = island.current;
    const sidebar = bar?.parentElement;
    if (!bar || !sidebar) return;
    const measure = () => {
      if (bar.offsetHeight) sidebar.style.setProperty('--island-height', `${bar.offsetHeight}px`);
    };
    measure();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    observer?.observe(bar);
    return () => {
      observer?.disconnect();
      sidebar.style.removeProperty('--island-height');
    };
  }, []);

  const view = useStore((s) => s.sidebar);
  const chatsUnread = useStore((s) => Object.values(s.chats).filter((c) => c.me.isMember && isUnreadChat(c) && !c.me.notificationsMuted).length);
  // the admin's support tickets are among the chats
  const unread = chatsUnread + useSupportFolderBadge();
  const settingsBadge = useSettingsBadge();
  const { press, menu } = useAccountsPress();
  const me = useStore((s) => s.me);
  const tabs: [SidebarView, string, React.ReactNode][] = [
    ['contacts', t.tabs.contacts, <UserRound size={26} key="c" />],
    ['calls', t.tabs.calls, <Phone size={25} key="p" />],
    ['chats', t.tabs.chats, <MessageCircle size={26} key="m" />],
    ['settings', t.tabs.profile, <ProfileIcon me={me} key="s" />],
  ];
  return (
    <nav ref={island} className="tab-bar no-swipe" aria-label={t.tabs.navigation}>
      <span className="tab-track" aria-hidden="true">
        <span style={{ transform: `translateX(${ROOT_VIEWS.indexOf(view) * 100}%)` }} />
      </span>
      {tabs.map(([id, label, icon]) => (
        <button
          key={id}
          className={view === id ? 'on' : ''}
          aria-current={view === id ? 'page' : undefined}
          onClick={() => ui.setSidebar(id)}
          {...(id === 'settings' ? press : {})}
        >
          <span className="tab-icon">
            {icon}
            {id === 'chats' && unread > 0 && <span className="tab-badge">{countBadge(unread)}</span>}
            {id === 'settings' && settingsBadge > 0 && <span className="tab-badge">{countBadge(settingsBadge)}</span>}
          </span>
          <span className="tab-label">{label}</span>
        </button>
      ))}
      {menu}
    </nav>
  );
}

/** Desktop menu destinations. Account/settings live only in the persistent footer. */
export function Rail() {
  const view = useStore((s) => s.sidebar);
  const chatsMap = useStore((s) => s.chats);
  const folders = useStore((s) => s.folders);
  const folderTab = useStore((s) => s.folderTab);
  const chats = useMemo(() => Object.values(chatsMap).filter((c) => c.me.isMember), [chatsMap]);
  const unreadIn = (list: ChatDTO[]) => list.filter((c) => isUnreadChat(c) && !c.me.notificationsMuted).length;
  const showSupport = useSupportFolder();
  const supportBadge = useSupportFolderBadge();
  // a folder that was deleted shows as "all"
  const current = folders.some((f) => f.id === folderTab) || (folderTab === 'support' && showSupport) ? folderTab : 'all';
  const items: { id: number | 'all' | 'support'; title: string; icon: React.ReactNode; n: number }[] = [
    { id: 'all', title: t.folders.railAll, icon: <MessageCircle size={26} />, n: unreadIn(chats.filter((c) => !c.archived)) },
    ...folders.map((f) => ({ id: f.id, title: f.title, icon: <FolderOpen size={26} />, n: unreadIn(chats.filter((c) => inFolder(c, f))) })),
    ...(showSupport ? [{ id: 'support' as const, title: t.folders.support, icon: <LifeBuoy size={26} />, n: supportBadge }] : []),
  ];
  const badge = (n: number) => n > 0 && <span className="tab-badge">{countBadge(n)}</span>;
  return (
    <nav className="rail">
      <div className="rail-list">
        {items.map((f) => (
          <button
            key={f.id}
            className={view === 'chats' && current === f.id ? 'on' : ''}
            onClick={() => {
              ui.setFolderTab(f.id);
              ui.setSidebar('chats');
            }}
          >
            <span className="tab-icon">
              {f.icon}
              {badge(f.n)}
            </span>
            <span className="rail-label">{f.title}</span>
          </button>
        ))}
        <div className="rail-divider" />
        <button className={view === 'contacts' ? 'on' : ''} onClick={() => ui.setSidebar('contacts')}>
          <span className="tab-icon">
            <Users size={26} />
          </span>
          <span className="rail-label">{t.tabs.contacts}</span>
        </button>
        <button className={view === 'calls' ? 'on' : ''} onClick={() => ui.setSidebar('calls')}>
          <span className="tab-icon">
            <Phone size={25} />
          </span>
          <span className="rail-label">{t.tabs.calls}</span>
        </button>
      </div>
    </nav>
  );
}

/** Big title with an optional button on the right, as on iOS. */
export function LargeHead({ title, action }: { title: string; action?: React.ReactNode }) {
  return (
    <div className="large-head">
      <h1>{title}</h1>
      {action}
    </div>
  );
}

export function RoundPlus({ label, onClick }: { label: string; onClick: (e: React.MouseEvent<HTMLButtonElement>) => void }) {
  return (
    <button className="round-plus" onClick={onClick} aria-label={label} title={label}>
      <Plus size={24} />
    </button>
  );
}

async function openPrivate(userId: number, navigate: (to: string) => void) {
  try {
    const c = await post<ChatDTO>('/api/chats/private', { userId });
    upsertChat(c);
    navigate(`/c/${c.id}`);
    return c;
  } catch (e) {
    toastError(e);
    return null;
  }
}

// ---------- calls ----------

const minutes = (sec: number) => (sec < 60 ? t.callsTab.seconds(sec) : t.callsTab.minutes(Math.round(sec / 60)));

function callDate(ts: number) {
  const d = new Date(ts);
  const today = new Date();
  if (d.toDateString() === today.toDateString()) return timeHM(ts);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getDate())}.${p(d.getMonth() + 1)}${d.getFullYear() !== today.getFullYear() ? `.${String(d.getFullYear()).slice(2)}` : ''}`;
}

/** Calls in a row with the same person and outcome show as one line: "Лера (2)". */
function groupCalls(list: CallLogEntry[]) {
  const out: { e: CallLogEntry; n: number }[] = [];
  for (const e of list) {
    const last = out[out.length - 1];
    if (
      last &&
      e.kind === 'private' &&
      last.e.kind === 'private' &&
      last.e.peer?.id === e.peer?.id &&
      last.e.status === e.status &&
      last.e.outgoing === e.outgoing &&
      last.e.video === e.video &&
      e.status !== 'answered' &&
      new Date(last.e.startedAt).toDateString() === new Date(e.startedAt).toDateString()
    ) {
      last.n++;
      continue;
    }
    out.push({ e, n: 1 });
  }
  return out;
}

function CallIcon({ e }: { e: CallLogEntry }) {
  if (e.kind === 'group') return e.linkToken ? <Link2 size={15} /> : <Users size={15} />;
  if (e.video) return <Video size={15} />;
  if (e.status === 'missed') return <PhoneMissed size={15} />;
  return e.outgoing ? <PhoneOutgoing size={15} /> : <PhoneIncoming size={15} />;
}

function callLabel(e: CallLogEntry) {
  if (e.kind === 'group') return `${e.linkToken ? t.callsTab.byLink : t.callsTab.group} · ${minutes(e.duration)}`;
  if (e.status === 'answered') return `${e.outgoing ? t.callsTab.outgoing : t.callsTab.incoming} · ${minutes(e.duration)}`;
  return t.callsTab.status[e.status];
}

export function CallsView() {
  const [filter, setFilter] = useState<'all' | 'missed'>('all');
  const [list, setList] = useState<CallLogEntry[] | null>(null);
  const [linkOpen, setLinkOpen] = useState(false);
  const [pickOpen, setPickOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const callIdle = useCall((s) => s.status === 'idle');
  const groupIdle = useGroupCall((s) => s.status === 'idle');
  const navigate = useNavigate();

  // a call that has just ended shows up at once
  useEffect(() => {
    get<CallLogEntry[]>(`/api/calls${filter === 'missed' ? '?missed=1' : ''}`)
      .then(setList)
      .catch(toastError);
  }, [filter, callIdle, groupIdle]);

  const rows = useMemo(() => groupCalls(list ?? []), [list]);

  const again = (e: CallLogEntry) => {
    if (e.kind === 'private' && e.peer) return void startCall(e.peer, e.video);
    if (e.chatId) return void joinGroupCall({ chatId: e.chatId });
    if (e.linkToken) return void joinGroupCall({ token: e.linkToken });
  };

  const info = async (e: CallLogEntry) => {
    if (e.kind === 'private' && e.peer) {
      if (await openPrivate(e.peer.id, navigate)) ui.openInfo({ kind: 'chat' });
    } else if (e.chatId) {
      navigate(`/c/${e.chatId}`);
    } else if (e.linkToken) {
      toast((await copyText(`${location.origin}/call/${e.linkToken}`)) ? t.gcall.linkCopied : t.common.copyFailed);
    }
  };

  return (
    <>
      <LargeHead
        title={t.tabs.calls}
        action={
          list?.length ? (
            <button className="head-text-btn" onClick={() => setConfirmClear(true)} aria-label={t.callsTab.clear}>
              <Trash2 size={20} />
            </button>
          ) : undefined
        }
      />
      <div className="side-body scroll tab-page">
        <div className="ios-actions">
          <button onClick={() => setPickOpen(true)}>
            <Phone size={22} /> {t.callsTab.callContact}
          </button>
          <button onClick={() => setLinkOpen(true)}>
            <Link2 size={22} /> {t.callsTab.newGroupCall}
          </button>
        </div>
        <div className="folder-tabs flat">
          {(['all', 'missed'] as const).map((f) => (
            <button key={f} className={filter === f ? 'on' : ''} onClick={() => setFilter(f)}>
              {f === 'all' ? t.callsTab.all : t.callsTab.missed}
            </button>
          ))}
        </div>
        {!list ? (
          <Spinner />
        ) : !rows.length ? (
          <div className="list-hint">{filter === 'missed' ? t.callsTab.emptyMissed : t.callsTab.empty}</div>
        ) : (
          <div className="call-log">
            {rows.map(({ e, n }) => {
              const name = e.kind === 'private' && e.peer ? fullName(e.peer) : e.title || t.gcall.title;
              return (
                <div key={e.id} className="call-row">
                  <button className="call-row-main" onClick={() => again(e)}>
                    {e.kind === 'private' && e.peer ? (
                      <Avatar id={e.peer.id} name={name} fileId={e.peer.avatarFileId} size={46} />
                    ) : (
                      <span className="call-group-avatar">
                        <Phone size={22} />
                      </span>
                    )}
                    <div className="call-row-text">
                      <b className={e.status === 'missed' ? 'danger-text' : ''}>
                        {e.kind === 'private' && e.peer ? <UserName user={e.peer} /> : name}
                        {n > 1 ? ` (${n})` : ''}
                      </b>
                      <small>
                        <CallIcon e={e} /> {callLabel(e)}
                      </small>
                    </div>
                    <span className="call-row-date">{callDate(e.startedAt)}</span>
                  </button>
                  <button className="icon-btn accent" onClick={() => void info(e)} aria-label={t.callsTab.info}>
                    <Info size={22} />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
      {linkOpen && <NewCallLinkModal onClose={() => setLinkOpen(false)} />}
      {pickOpen && <CallPicker onClose={() => setPickOpen(false)} />}
      {confirmClear && (
        <Confirm
          title={t.callsTab.clearTitle}
          text={t.callsTab.clearText}
          confirmLabel={t.callsTab.clear}
          danger
          onClose={() => setConfirmClear(false)}
          onConfirm={async () => {
            try {
              await del('/api/calls');
              setList([]);
            } catch (e) {
              toastError(e);
            }
          }}
        />
      )}
    </>
  );
}

/** "Позвонить контакту": a person and audio or video. */
function CallPicker({ onClose }: { onClose: () => void }) {
  const [users, setUsers] = useState<UserDTO[] | null>(null);
  const [q, setQ] = useState('');
  useEffect(() => {
    get<UserDTO[]>('/api/contacts').then(setUsers).catch(toastError);
  }, []);
  const shown = (users ?? []).filter((u) => matches(u, q));
  return (
    <Modal title={t.callsTab.callContact} onClose={onClose} className="call-picker">
      <div className="search-box inline">
        <Search size={18} />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t.contacts.search} />
      </div>
      {!users ? (
        <Spinner />
      ) : (
        <div className="call-picker-list">
          {shown.map((u) => (
            <div key={u.id} className="contact-row">
              <Avatar id={u.id} name={fullName(u)} fileId={u.avatarFileId} size={40} online={u.online} />
              <div className="contact-text">
                <b><UserName user={u} /></b>
                <small className={u.online ? 'accent' : ''}>{lastSeen(u)}</small>
              </div>
              <button
                className="icon-btn accent"
                aria-label={t.call.call}
                onClick={() => {
                  onClose();
                  void startCall(u, false);
                }}
              >
                <Phone size={20} />
              </button>
              <button
                className="icon-btn accent"
                aria-label={t.call.video}
                onClick={() => {
                  onClose();
                  void startCall(u, true);
                }}
              >
                <Video size={20} />
              </button>
            </div>
          ))}
          {!shown.length && <div className="list-hint">{t.common.nothingFound}</div>}
        </div>
      )}
    </Modal>
  );
}

// ---------- contacts ----------

function matches(u: UserDTO, q: string) {
  const s = q.trim().toLowerCase().replace(/^@/, '');
  if (!s) return true;
  return fullName(u).toLowerCase().includes(s) || u.username.toLowerCase().includes(s);
}

const letterOf = (u: UserDTO) => {
  const ch = fullName(u).replace(/^@/, '').trim()[0]?.toUpperCase() ?? '#';
  return /\p{L}/u.test(ch) ? ch : '#';
};

export function ContactsView() {
  const [users, setUsers] = useState<UserDTO[] | null>(null);
  const [q, setQ] = useState('');
  const [byPhone, setByPhone] = useState<UserDTO[]>([]);
  const [adding, setAdding] = useState<string | null>(null);
  const live = useStore((s) => s.users);
  const rev = useStore((s) => s.contactsRev);
  const listRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();

  useEffect(() => {
    get<UserDTO[]>('/api/contacts').then(setUsers).catch(toastError);
  }, [rev]);

  // a whole phone number is looked up on the server (numbers are not in the list)
  useEffect(() => {
    const digits = q.replace(/\D/g, '');
    if (digits.length < 7) return setByPhone([]);
    const timer = setTimeout(() => {
      get<SearchResult>(`/api/search?q=${encodeURIComponent(q)}`)
        .then((r) => setByPhone(r.users))
        .catch(() => {});
    }, 250);
    return () => clearTimeout(timer);
  }, [q]);

  // online status and names follow the live updates
  const fresh = (users ?? []).map((u) => ({ ...u, ...(live[u.id] ?? {}) }) as UserDTO);
  const sorted = fresh
    .filter((u) => matches(u, q))
    .sort((a, b) => fullName(a).localeCompare(fullName(b), 'ru', { sensitivity: 'base' }));
  const extra = byPhone.filter((u) => !sorted.some((s) => s.id === u.id));
  const sections: [string, UserDTO[]][] = [];
  for (const u of [...extra, ...sorted]) {
    const l = letterOf(u);
    const last = sections[sections.length - 1];
    if (last && last[0] === l) last[1].push(u);
    else sections.push([l, [u]]);
  }
  // Cyrillic, then Latin, then the rest
  const rank = (l: string) => (l === '#' ? 2 : /[А-ЯЁ]/.test(l) ? 0 : 1);
  sections.sort((a, b) => rank(a[0]) - rank(b[0]) || a[0].localeCompare(b[0], 'ru'));

  // people you write to who are not in the list yet: one tap adds them
  const chats = useStore((s) => s.chats);
  const meId = useStore((s) => s.me?.id);
  const suggested = useMemo(() => {
    if (!users) return [];
    const have = new Set(users.map((u) => u.id));
    return Object.values(chats)
      .filter((c) => c.type === 'private' && c.me.isMember && c.peer && !c.peer.isBot && c.peer.id !== meId && !have.has(c.peer.id) && c.lastMessage)
      .sort((a, b) => b.lastActivityAt - a.lastActivityAt)
      .slice(0, 5)
      .map((c) => ({ ...c.peer!, ...(live[c.peer!.id] ?? {}) }) as UserDTO);
  }, [chats, users, live, meId]);
  const [addingId, setAddingId] = useState<number | null>(null);
  const suggestNode = !q && suggested.length > 0 && (
    <div className="contact-suggest">
      <div className="contact-letter">{t.contacts.suggested}</div>
      {suggested.map((u) => (
        <div key={u.id} className="contact-row">
          <Avatar id={u.id} name={fullName(u)} fileId={u.avatarFileId} size={44} online={u.online} />
          <button className="contact-text" onClick={() => void openPrivate(u.id, navigate)}>
            <b><UserName user={u} /></b>
            <small className={u.online ? 'accent' : ''}>{lastSeen(u)}</small>
          </button>
          <button
            className="btn small primary"
            disabled={addingId === u.id}
            onClick={async () => {
              setAddingId(u.id);
              try {
                await addContact(u);
                toast(t.contacts.addedToast(fullName(u)));
              } catch (e) {
                toastError(e);
              } finally {
                setAddingId(null);
              }
            }}
          >
            {t.contacts.addButton}
          </button>
        </div>
      ))}
    </div>
  );

  const jump = (l: string) => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-letter="${CSS.escape(l)}"]`);
    el?.scrollIntoView({ block: 'start' });
  };

  return (
    <>
      <LargeHead title={t.tabs.contacts} action={<RoundPlus label={t.contacts.add} onClick={() => setAdding('')} />} />
      <div className="tab-search">
        <div className="search-box">
          <Search size={18} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t.contacts.search} />
          {q && (
            <button className="icon-btn small" onClick={() => setQ('')} aria-label={t.common.clear}>
              <X size={16} />
            </button>
          )}
        </div>
      </div>
      <div className="side-body scroll tab-page contacts" ref={listRef}>
        {!users ? (
          <Spinner />
        ) : !sections.length ? (
          q ? (
            <>
              <div className="list-hint">{t.common.nothingFound}</div>
              <div className="ios-actions">
                <button onClick={() => setAdding(q.trim())}>
                  <Search size={22} /> {t.contacts.searchAll(q.trim())}
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="list-hint">
                <b>{t.contacts.empty}</b>
                <br />
                {t.contacts.emptyHint}
              </div>
              <div className="ios-actions">
                <button onClick={() => setAdding('')}>
                  <UserPlus size={22} /> {t.contacts.add}
                </button>
                <button onClick={() => void inviteFriends()}>
                  <Link2 size={22} /> {t.contacts.invite}
                </button>
              </div>
              {suggestNode}
            </>
          )
        ) : (
          <>
          {suggestNode}
          {sections.map(([letter, list]) => (
            <div key={letter} data-letter={letter}>
              <div className="contact-letter">{letter}</div>
              {list.map((u) => (
                <button key={u.id} className="contact-row" onClick={() => void openPrivate(u.id, navigate)}>
                  <Avatar id={u.id} name={fullName(u)} fileId={u.avatarFileId} size={44} online={u.online} />
                  <div className="contact-text">
                    <b><UserName user={u} /></b>
                    <small className={u.online ? 'accent' : ''}>{lastSeen(u)}</small>
                  </div>
                </button>
              ))}
            </div>
          ))}
          </>
        )}
      </div>
      {adding !== null && (
        <AddContactModal have={new Set((users ?? []).map((u) => u.id))} initialQuery={adding} onClose={() => setAdding(null)} />
      )}
      {sections.length > 6 && !q && (
        <div className="letter-rail">
          {sections.map(([l]) => (
            <button key={l} onClick={() => jump(l)}>
              {l}
            </button>
          ))}
        </div>
      )}
    </>
  );
}
