import type { AdminChatDTO, AdminGroupDTO, AdminStats, AdminUserDTO, AppStatus, ChatDTO, MessageDTO, UserDTO } from '@timba/shared';
import {
  ArrowLeft,
  Coins,
  BarChart3,
  ChevronRight,
  FileText,
  Megaphone,
  MessageCircle,
  MessagesSquare,
  RefreshCw,
  Search,
  Send,
  Settings2,
  ShieldCheck,
  Trash2,
  Users,
  UsersRound,
  X,
  LifeBuoy,
  Type,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { API_BASE, del, fileUrl, get, post, put } from '../lib/api';
import { logoUrl } from '../lib/branding';
import { chatListTime, dayLabel, fileSize, fullName, lastSeen, messagePreview, nameColor, timeHM } from '../lib/format';
import { type AdminTab, toast, toastError, ui, upsertChat, useStore } from '../store';
import AdminBank from './AdminBank';
import AdminLabels from './AdminLabels';
import AdminPremium from './AdminPremium';
import { PremiumStar } from './Premium';
import { AdminSupport } from './Support';
import { AdminUserModal } from './AdminUser';
import { Avatar, Confirm, Spinner, Toggle } from './ui';
import { t } from '../strings';

export default function AdminPanel() {
  const target = useStore((s) => s.adminTarget);
  const [tab, setTab] = useState<AdminTab>(target.tab);
  useEffect(() => setTab(target.tab), [target]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // a dialog on top of the panel closes first
      if (e.key === 'Escape' && !document.querySelector('.modal-backdrop')) ui.setAdminOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const tabs: [AdminTab, string, React.ReactNode][] = [
    ['stats', t.admin.tabStats, <BarChart3 size={20} key="a" />],
    ['users', t.admin.tabUsers, <Users size={20} key="b" />],
    ['chats', t.admin.tabChats, <MessagesSquare size={20} key="c" />],
    ['groups', t.admin.tabGroups, <UsersRound size={20} key="d" />],
    ['bank', t.admin.tabBank, <Coins size={20} key="f" />],
    ['premium', t.admin.tabPremium, <PremiumStar size={20} key="p" />],
    ['support', t.admin.tabSupport, <LifeBuoy size={20} key="g" />],
    ['labels', t.admin.tabLabels, <Type size={20} key="h" />],
    ['system', t.admin.tabSystem, <Settings2 size={20} key="e" />],
  ];
  return createPortal(
    <div className="admin-overlay" onMouseDown={(e) => e.target === e.currentTarget && ui.setAdminOpen(false)}>
      <div className="admin">
        <div className="admin-head">
          <ShieldCheck size={24} className="accent" />
          <h2>{t.admin.title}</h2>
          <button className="icon-btn" onClick={() => ui.setAdminOpen(false)} aria-label={t.common.close}>
            <X size={22} />
          </button>
        </div>
        <div className="admin-main">
          <nav className="admin-tabs">
            {tabs.map(([id, label, icon]) => (
              <button key={id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)} title={label}>
                {icon}
                <span>{label}</span>
              </button>
            ))}
          </nav>
          <div className={`admin-body${tab === 'chats' || tab === 'support' ? ' flush' : ' scroll'}`}>
            {tab === 'stats' && <StatsTab />}
            {tab === 'users' && <UsersTab />}
            {tab === 'chats' && (
              <ChatsTab
                key={target.userId ?? 0}
                userFilter={target.userId ? { id: target.userId, username: target.username ?? '' } : null}
              />
            )}
            {tab === 'groups' && <GroupsTab />}
            {tab === 'bank' && <AdminBank />}
            {tab === 'premium' && <AdminPremium />}
            {tab === 'support' && <AdminSupport />}
            {tab === 'labels' && <AdminLabels />}
            {tab === 'system' && <SystemTab />}
          </div>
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
            <button key={user.id} className="admin-row clickable" onClick={() => setManage(user.id)}>
              <Avatar id={user.id} name={fullName(user)} fileId={user.avatarFileId} size={36} online={user.online} />
              <div className="admin-row-body">
                <b>{fullName(user)}</b>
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
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<UserFilter>('all');
  const [list, setList] = useState<AdminUserDTO[] | null>(null);
  const [manage, setManage] = useState<number | null>(null);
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
      </div>
      {!list && <Spinner />}
      <div className="admin-list">
        {list?.map((u) => (
          <div key={u.id} className={`admin-row clickable${u.isBanned ? ' banned' : ''}`} onClick={() => setManage(u.id)}>
            <Avatar id={u.id} name={fullName(u)} fileId={u.avatarFileId} size={42} online={u.online} />
            <div className="admin-row-body">
              <b>{fullName(u)}</b>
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
        ))}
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
              <span>{fullName(u)}</span>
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
                      {m.sender ? fullName(m.sender) : t.admin.deletedUser}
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
              <button className="icon-btn danger" title={t.common.delete} onClick={() => setRemove(g)}>
                <Trash2 size={18} />
              </button>
            </div>
          </div>
        ))}
        {list && !list.length && <div className="list-hint">{t.admin.noGroups}</div>}
      </div>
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

function SystemTab() {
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
      <div className="settings-caption">{t.admin.sectionBrand}</div>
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

      <div className="settings-caption">{t.admin.sectionLogo}</div>
      <div className="settings-group logo-group">
        <div className="logo-row">
          <img src={logoUrl(s)} alt="" className="logo-preview" />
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

      <div className="settings-caption">{t.admin.sectionDonate}</div>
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

      <div className="settings-caption">{t.admin.sectionTopup}</div>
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

      <div className="settings-caption">{t.premium.title}</div>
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

      <div className="settings-caption">{t.admin.sectionSupport}</div>
      <div className="settings-group">
        <div className="settings-row">
          <div>
            <div>{t.admin.supportBot}</div>
            <small className="muted-text">{t.admin.supportBotHint}</small>
          </div>
          <Toggle checked={s.supportBot} onChange={(v) => void save({ supportBot: v })} />
        </div>
      </div>

      <div className="settings-caption">{t.admin.sectionAnnouncement}</div>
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

      <div className="settings-caption">{t.admin.sectionAccess}</div>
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
      <div className="settings-group">
        <div className="settings-row">
          <div>
            <div>{t.admin.registrationOpen}</div>
            <small className="muted-text">{t.admin.registrationHint}</small>
          </div>
          <Toggle checked={s.registrationOpen} onChange={(v) => save({ registrationOpen: v })} />
        </div>
      </div>

      <div className="settings-caption">{t.admin.sectionFeatures}</div>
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
        <label className="field">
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

      <div className="settings-caption">{t.admin.sectionBroadcast}</div>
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
