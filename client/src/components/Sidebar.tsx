import { emptyFilters, filterParams, SearchFilters } from './SearchFilters';
import type { ChatDTO, MessageDTO, MessageSearchResult, SearchResult } from '@timba/shared';
import { MAX_PINNED_CHATS, stripFormatting } from '@timba/shared';
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Bell,
  BellOff,
  Check,
  CheckCheck,
  CircleDot,
  Eraser,
  FolderPlus,
  Mail,
  Megaphone,
  SlidersHorizontal,
  AtSign,
  Pencil,
  Phone,
  Pin,
  PinOff,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { get, post } from '../lib/api';
import { LIST_VIEWS, PARENT_VIEW, useDesktop } from '../lib/desktop';
import { chatListTime, fullName, messagePreview } from '../lib/format';
import { inFolder, isUnreadChat, sortChats } from '../lib/folders';
import {
  archiveChat,
  fetchChat,
  pinChat,
  readAllChats,
  setMarkedUnread,
  setNotifications,
  setPendingJump,
  toastError,
  ui,
  upsertChat,
  useStore,
  draftKey,
} from '../store';
import { ClearHistoryModal } from './ClearHistory';
import { DeleteChatModal } from './DeleteChat';
import { ChatFoldersModal } from './Folders';
import { DragGrip, type DragHandleProps, Sortable } from './Sortable';
import { MuteMenu } from './MuteMenu';
import { SupportFolder } from './SupportFolder';
import { NewCallLinkModal } from './GroupCallScreen';
import NewChannel from './NewChannel';
import NewGroup from './NewGroup';
import Settings from './Settings';
import { DesktopNavigation } from './DesktopNavigation';
import { NotificationBell } from './NotificationCenter';
import { CallsView, ContactsView, LargeHead, ROOT_VIEWS, RoundPlus, TabBar } from './Tabs';
import { useSwipeBack } from '../lib/swipeBack';
import { useSwipeRow } from '../lib/swipeRow';
import { useSupportFolder, useSupportFolderBadge } from '../lib/support';
import { Avatar, Confirm, ContextMenu, type MenuItem, useLongPress } from './ui';
import { t } from '../strings';
import { ChatTitle, UserName } from './UserName';
import { marked } from './MessageBubble';

export default function Sidebar({ activeChatId, activeTicketId = null }: { activeChatId: number | null; activeTicketId?: number | null }) {
  const view = useStore((s) => s.sidebar);
  const desktop = useDesktop();
  const swipeRoot = useRef<HTMLElement>(null);
  useSwipeBack(swipeRoot, () => {
    ui.setSidebar(PARENT_VIEW[view] ?? (['settings', 'contacts', 'calls', 'newGroup', 'newChannel'].includes(view) ? 'chats' : 'settings'));
  }, !desktop && view !== 'chats', false, view);
  // Desktop sections share the same settings navigation and centered frame.
  if (desktop && !LIST_VIEWS.includes(view)) {
    return (
      <>
        <aside className="sidebar desktop-sidebar">
          <DesktopNavigation />
          <Settings pane="menu" />
        </aside>
        <section className={`sidebar settings-content${WIDE_VIEWS.includes(view) ? ' wide' : ''}`}>
          <Settings pane="content" />
          <button className="icon-btn settings-close" aria-label={t.common.close} onClick={() => ui.setSidebar('chats')}><X size={22} /></button>
        </section>
      </>
    );
  }
  return (
    <>
      <aside ref={swipeRoot} className={`sidebar${desktop ? ' desktop-sidebar' : ''}`}>
        {desktop && <DesktopNavigation />}
        {view === 'chats' && <ChatsView activeChatId={activeChatId} activeTicketId={activeTicketId} />}
        {view === 'contacts' && <ContactsView />}
        {view === 'calls' && <CallsView />}
        {view === 'newGroup' && <NewGroup />}
        {view === 'newChannel' && <NewChannel />}
        {!LIST_VIEWS.includes(view) && <Settings />}
        {!desktop && ROOT_VIEWS.includes(view) && <TabBar />}
      </aside>
    </>
  );
}

/** the screens that need more room than a settings page */
const WIDE_VIEWS = ['games', 'casino', 'pvp', 'pvpMatch'];

function ChatsView({ activeChatId, activeTicketId }: { activeChatId: number | null; activeTicketId: number | null }) {
  const chatsMap = useStore((s) => s.chats);
  const loaded = useStore((s) => s.chatsLoaded);
  const meId = useStore((s) => s.me?.id);
  const [query, setQuery] = useState('');
  const [quick, setQuick] = useState<'unread' | 'mentions' | 'drafts' | 'pinned' | null>(null);
  const drafts = useStore(s => quick === 'drafts' ? s.drafts : null);
  const [compact, setCompact] = useState(() => {
    try { return localStorage.getItem('tg.compactChatFilters') === '1'; }
    catch { return false; }
  });
  const FilterIcon = quick === 'mentions' ? AtSign : quick === 'drafts' ? Pencil : quick === 'pinned' ? Pin : SlidersHorizontal;
  const searchInput = useRef<HTMLInputElement>(null);
  const [retry, setRetry] = useState(0);
  const [directoryFailed, setDirectoryFailed] = useState(false);
  const [messagesFailed, setMessagesFailed] = useState(false);
  const [searchFocused, setSearchFocused] = useState(false);
  const [result, setResult] = useState<SearchResult | null>(null);
  const [found, setFound] = useState<MessageDTO[]>([]);
  const [filters, setFilters] = useState(emptyFilters);
  const [searchPage, setSearchPage] = useState<MessageSearchResult | null>(null);
  const [moreBusy, setMoreBusy] = useState(false);
  const searchVersion = useRef(0);
  const params = filterParams(filters);
  const messageUrl = `/api/search/messages?q=${encodeURIComponent(query.trim())}&${params}`;
  const [fabMenu, setFabMenu] = useState<{ x: number; y: number } | null>(null);
  const [callLink, setCallLink] = useState(false);
  // «Изменить»: the pinned chats can be dragged into another order, and any chat can be pinned or unpinned
  const [editing, setEditing] = useState(false);
  const folders = useStore((s) => s.folders);
  const desktop = useDesktop();
  const tab = useStore((s) => s.folderTab);
  const setTab = ui.setFolderTab;
  const [showArchive, setShowArchive] = useState(false);
  const navigate = useNavigate();
  // the admin's folder «Поддержка» is the tickets, which look like chats
  const showSupport = useSupportFolder();
  const inSupport = tab === 'support' && showSupport;
  const supportBadge = useSupportFolderBadge();

  const chats = useMemo(() => sortChats(Object.values(chatsMap).filter((c) => c.me.isMember)), [chatsMap]);
  const folder = typeof tab === 'number' ? (folders.find((f) => f.id === tab) ?? null) : null;
  const archived = chats.filter((c) => c.archived);
  const visible = showArchive ? archived : folder ? chats.filter((c) => inFolder(c, folder)) : chats.filter((c) => !c.archived);
  const unreadIn = (list: ChatDTO[]) => list.filter((c) => isUnreadChat(c) && !c.me.notificationsMuted).length;

  const term = query.trim();
  const q = term.toLowerCase().replace(/^@/, '');
  const searching = searchFocused || !!term || !!params;
  const showUnreadFilter = !searching && !editing && !inSupport;
  const activeFilter = showUnreadFilter ? quick : null;
  const searchActive = !inSupport && (!!term || !!params);
  const directoryPending = !!q && !result && !directoryFailed;
  const messagesPending = !searchPage && !messagesFailed;
  const closeSearch = useCallback(() => {
    setQuery('');
    setFilters(emptyFilters);
    setSearchFocused(false);
    searchInput.current?.blur();
  }, []);

  useEffect(() => {
    const version = ++searchVersion.current;
    setMoreBusy(false);
    setSearchPage(null);
    setFound([]);
    setResult(null);
    setDirectoryFailed(false);
    setMessagesFailed(false);
    if (!searchActive) return;
    const timer = setTimeout(() => {
      if (q) {
        get<SearchResult>(`/api/search?q=${encodeURIComponent(term)}`)
          .then(r => { if (version === searchVersion.current) setResult(r); })
          .catch(() => { if (version === searchVersion.current) setDirectoryFailed(true); });
      }
      get<MessageSearchResult>(messageUrl)
        .then(r => {
          if (version !== searchVersion.current) return;
          setFound(r.messages);
          setSearchPage(r);
        })
        .catch(() => { if (version === searchVersion.current) setMessagesFailed(true); });
    }, 250);
    return () => {
      searchVersion.current++;
      clearTimeout(timer);
    };
  }, [term, q, searchActive, messageUrl, retry]);

  const unreadTotal = showUnreadFilter ? visible.filter(isUnreadChat).length : 0;
  const quickFilters = ['mentions', 'drafts', 'pinned'] as const;
  const matchesQuick = (c: ChatDTO) => {
    switch (activeFilter) {
      case 'unread': return isUnreadChat(c);
      case 'mentions': return c.unreadMentions.length > 0;
      case 'drafts': return !!drafts?.[draftKey(c.id)]?.trim();
      case 'pinned': return !!c.pinnedAt;
      default: return true;
    }
  };
  const local: ChatDTO[] = q
    ? chats.filter(
        (c) =>
          c.title.toLowerCase().includes(q) ||
          c.peer?.username.toLowerCase().includes(q) ||
          c.publicUsername?.toLowerCase().includes(q),
      )
    : searchActive ? [] : visible.filter(matchesQuick);

  const localIds = new Set(local.map((c) => c.id));
  const peerIds = new Set(local.map((c) => c.peer?.id).filter(Boolean));

  const openUser = async (userId: number) => {
    try {
      const c = await post<ChatDTO>('/api/chats/private', { userId });
      upsertChat(c);
      closeSearch();
      navigate(`/c/${c.id}`);
    } catch (e) {
      toastError(e);
    }
  };

  // one function for every row: a row redraws only when its own chat changes
  const openChat = useCallback(
    (id: number) => {
      closeSearch();
      navigate(`/c/${id}`);
    },
    [navigate, closeSearch],
  );

  // The menu restores focus to its opener on unmount. Focus the field after that cleanup.
  useEffect(() => {
    if (searchFocused && !fabMenu) searchInput.current?.focus();
  }, [searchFocused, fabMenu]);

  // Alt+↑ / Alt+↓ open the chat above or below the open one, like in Telegram Desktop
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || document.querySelector('.modal-backdrop, .ctx-menu, .navigation-panel, .viewer')) return;
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.code === 'KeyF' && desktop && searchInput.current) {
        e.preventDefault();
        searchInput.current.focus();
        searchInput.current.select();
        return;
      }
      if (!e.altKey || e.ctrlKey || e.metaKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
      // in a field with text the keys move the caret (by paragraph on a Mac)
      const el = e.target as HTMLElement;
      if ((el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) && el.value) return;
      const ids = [...(listRef.current?.querySelectorAll<HTMLElement>('.chat-swipe[data-chat]') ?? [])].map((el) => Number(el.dataset.chat));
      if (!ids.length) return;
      e.preventDefault();
      const at = activeChatId === null ? -1 : ids.indexOf(activeChatId);
      const next = e.key === 'ArrowDown' ? (at < 0 ? 0 : Math.min(at + 1, ids.length - 1)) : at < 0 ? ids.length - 1 : Math.max(at - 1, 0);
      if (ids[next] !== activeChatId) navigate(`/c/${ids[next]}`);
      document.querySelector(`.chat-swipe[data-chat="${ids[next]}"]`)?.scrollIntoView({ block: 'nearest' });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeChatId, navigate, desktop]);

  // when the order changes (a chat is pinned, a new message lifts a chat) the rows glide to their places instead of jumping
  const tabsRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const strip = tabsRef.current;
    if (!strip) return;
    const active = strip.querySelector<HTMLElement>('.chat-quick [aria-pressed=true]') ?? strip.querySelector<HTMLElement>('.folder-tabs .on');
    active?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [tab, searching, compact, quick, showArchive, folders]);

  const listRef = useRef<HTMLDivElement>(null);
  const tops = useRef(new Map<number, number>());
  useLayoutEffect(() => {
    tops.current.clear();
    listRef.current?.scrollTo({ top: 0 });
  }, [quick, tab, showArchive, messageUrl]);
  const order = local.map((c) => c.id).join(',');
  const lastOrder = useRef(order);
  // every render notes where the rows stand; only a change of the order moves them
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const base = list.getBoundingClientRect().top - list.scrollTop;
    const next = new Map<number, number>();
    const moved = lastOrder.current !== order;
    lastOrder.current = order;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    list.querySelectorAll<HTMLElement>('.chat-swipe[data-chat]').forEach((el) => {
      const id = Number(el.dataset.chat);
      const top = el.getBoundingClientRect().top - base;
      next.set(id, top);
      const was = tops.current.get(id);
      if (moved && !reduce && was !== undefined && Math.abs(was - top) > 2 && typeof el.animate === 'function') {
        el.animate([{ transform: `translateY(${was - top}px)` }, { transform: 'none' }], { duration: 420, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
      }
    });
    tops.current = next;
  });

  // Keep the search field mounted when it gains focus, including on iOS.
  const toolbar = (
    <>
      {!searching && !showArchive && (
        <LargeHead
          title={t.tabs.chats}
          action={
            editing ? (
              <button className="head-text-btn" onClick={() => setEditing(false)}>
                {t.common.done}
              </button>
            ) : (
              <div className="head-actions">
                <NotificationBell />
                {!inSupport && (
                  <RoundPlus
                    label={t.sidebar.newChat}
                    onClick={(e) => {
                      const r = e.currentTarget.getBoundingClientRect();
                      setFabMenu({ x: r.right - 230, y: r.bottom + 6 });
                    }}
                  />
                )}
              </div>
            )
          }
        />
      )}
      <div className="tab-search">
        {showArchive && !searching && (
          <button className="icon-btn" onClick={() => setShowArchive(false)} aria-label={t.common.back}>
            <ArrowLeft size={22} />
          </button>
        )}
        {showUnreadFilter && (
          <button
            type="button"
            className="unread-filter"
            aria-label={t.sidebar.unreadFilter}
            title={t.sidebar.unreadFilter}
            aria-pressed={quick === 'unread'}
            onClick={() => {
              setQuick(old => old === 'unread' ? null : 'unread');
            }}
          >
            <Mail size={20} aria-hidden="true" />
            {unreadTotal > 0 && <span aria-hidden="true">{unreadTotal > 99 ? '99+' : unreadTotal}</span>}
          </button>
        )}
        <div className="search-box">
          <Search size={18} />
          {showUnreadFilter && (
            <button type="button" className="quick-toggle"
              aria-expanded={!compact}
              aria-label={compact ? t.sidebar.showQuick : t.sidebar.hideQuick}
              title={quick && quick !== 'unread' ? t.sidebar.quick[quick] : compact ? t.sidebar.showQuick : t.sidebar.hideQuick}
              data-filtered={!!quick && quick !== 'unread'}
              onClick={() => {
                setCompact(!compact);
                try { localStorage.setItem('tg.compactChatFilters', compact ? '0' : '1'); }
                catch { /* Storage is optional in private browsing. */ }
              }}>
              <FilterIcon size={17} />
            </button>
          )}
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onFocus={() => setSearchFocused(true)}
            ref={searchInput}
            aria-label={t.sidebar.search}
            aria-keyshortcuts={desktop ? 'Control+Shift+F Meta+Shift+F' : undefined}
            enterKeyHint="search"
            onKeyDown={e => {
              if (e.nativeEvent.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
              if (e.key === 'Escape') closeSearch();
              if (e.key === 'ArrowDown' || (e.key === 'Enter' && searchActive)) {
                const first = listRef.current?.querySelector<HTMLButtonElement>('button.chat-item');
                if (!first) return;
                e.preventDefault();
                if (e.key === 'Enter') first.click();
                else first.focus();
              }
            }}
            placeholder={t.sidebar.search}
          />
          {query && (
            <button className="icon-btn small" onClick={() => { setQuery(''); searchInput.current?.focus(); }} aria-label={t.common.clear}>
              <X size={16} />
            </button>
          )}
        </div>
        {searching && (
          <button
            className="head-text-btn"
            onMouseDown={(e) => e.preventDefault()}
            onClick={closeSearch}
          >
            {t.common.cancel}
          </button>
        )}
      </div>
    </>
  );
  const quickTabs = showUnreadFilter && !compact && (
    <div className="chat-quick no-swipe" role="group" aria-label={t.enhance.filters}>
      {quickFilters.map(key => (
        <button type="button" key={key} aria-pressed={quick === key}
          onClick={() => setQuick(old => old === key ? null : key)}>
          {t.sidebar.quick[key]}
        </button>
      ))}
    </div>
  );
  const folderTabs = (folders.length > 0 || showSupport) && !searching && !showArchive && (
    <div className="folder-tabs">
      {[{ id: 'all' as const, title: t.folders.all, list: chats.filter((c) => !c.archived) }, ...folders.map((f) => ({ id: f.id, title: f.title, list: chats.filter((c) => inFolder(c, f)) }))].map((f) => {
        const n = unreadIn(f.list);
        return (
          <button key={f.id} className={tab === f.id || (f.id === 'all' && !folder && !inSupport) ? 'on' : ''} onClick={() => setTab(f.id)}>
            {f.title}
            {n > 0 && <span className="badge">{n}</span>}
          </button>
        );
      })}
      {showSupport && (
        <button className={inSupport ? 'on' : ''} onClick={() => setTab('support')}>
          {t.folders.support}
          {supportBadge > 0 && <span className="badge">{supportBadge > 99 ? '99+' : supportBadge}</span>}
        </button>
      )}
    </div>
  );

  return (
    <>
      <header className="chats-header">
        {toolbar}
        {(folderTabs || quickTabs) && (
          <div ref={tabsRef} className="chats-tabs no-swipe" onWheel={e => {
            if (!e.deltaX && !e.shiftKey && !e.ctrlKey) e.currentTarget.scrollLeft += e.deltaY;
          }}>
            {folderTabs}{quickTabs}
          </div>
        )}
      </header>
      {searching && !inSupport && <SearchFilters value={filters} onChange={setFilters} />}
      {inSupport ? (
      <div className="chat-list scroll">
        <SupportFolder query={query} activeId={desktop ? activeTicketId : null} />
      </div>
      ) : (
      <div className="chat-list scroll" ref={listRef} onKeyDown={e => {
        if (!searching || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
        if (e.key === 'Escape') { closeSearch(); return; }
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        const rows = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('button.chat-item')];
        const index = rows.findIndex(row => row === e.target);
        if (index < 0) return;
        e.preventDefault();
        if (index === 0 && e.key === 'ArrowUp') searchInput.current?.focus();
        else rows[index + (e.key === 'ArrowUp' ? -1 : 1)]?.focus();
      }}>
        {showArchive && !searching && <div className="list-section">{t.folders.archive}</div>}
        {!showArchive && !searching && !editing && !folder && archived.length > 0 && (
          <button className="chat-item archive-row" onClick={() => setShowArchive(true)}>
            <span className="avatar archive-avatar">
              <Archive size={24} />
            </span>
            <div className="chat-item-body">
              <div className="chat-item-top">
                <span className="chat-item-title">{t.folders.archive}</span>
              </div>
              <div className="chat-item-bottom">
                <span className="chat-item-preview">{archived.map((c) => c.title).join(', ')}</span>
                {unreadIn(archived) > 0 && <span className="badge muted">{unreadIn(archived)}</span>}
              </div>
            </div>
          </button>
        )}
        {!loaded && <div className="list-hint">{t.common.loading}</div>}
        {loaded && activeFilter && !local.length && (
          <div className="list-hint" role="status">
            <span>{activeFilter === 'unread' ? t.sidebar.noUnreadChats : t.sidebar.quickEmpty[activeFilter]}</span>
            <button className="btn text block" onClick={() => setQuick(null)}>{t.enhance.resetFilters}</button>
          </div>
        )}
        {loaded && !activeFilter && !searchActive && chats.length > 0 && (folder || showArchive) && !visible.length && <div className="list-hint">{t.folders.empty}</div>}
        {loaded && !activeFilter && !searchActive && chats.length === 0 && (
          <div className="list-hint">
            {t.sidebar.emptyTitle}
            <br />
            {t.sidebar.emptyHint}
          </div>
        )}
        {editing && !q ? (
          <EditList chats={local} meId={meId!} />
        ) : (
          local.map((c) => (
            // on a phone the open chat has the whole screen, so the list marks nothing: the mark would only show while the
            // list slides in under a swipe back (and fade out on it)
            <ChatItem key={c.id} chat={c} active={desktop && c.id === activeChatId} meId={meId!} onOpen={openChat} />
          ))
        )}

        {searchActive && (
          <>
            {[
              { bots: false, title: t.sidebar.users },
              { bots: true, title: t.sidebar.bots },
            ].map(({ bots, title }) => {
              const list = (result?.users ?? []).filter((u) => !peerIds.has(u.id) && !!u.isBot === bots);
              if (!list.length) return null;
              return (
                <div key={title}>
                  <div className="list-section">{title}</div>
                  {list.map((u) => (
                    <button key={`u${u.id}`} className="chat-item" onClick={() => openUser(u.id)}>
                      <Avatar id={u.id} name={fullName(u)} fileId={u.avatarFileId} online={u.online} />
                      <div className="chat-item-body">
                        <div className="chat-item-top">
                          <span className="chat-item-title">
                            {u.id === meId ? t.common.savedMessages : <UserName user={u} />}
                          </span>
                        </div>
                        <div className="chat-item-bottom">
                          <span className="chat-item-preview accent">@{u.username}</span>
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              );
            })}
            {(['group', 'channel'] as const).map((kind) => {
              const list = (result?.groups ?? []).filter((g) => !localIds.has(g.id) && g.type === kind);
              if (!list.length) return null;
              return (
                <div key={kind}>
                  <div className="list-section">{kind === 'group' ? t.sidebar.publicGroups : t.sidebar.publicChannels}</div>
                  {list.map((g) => (
                <button
                  key={`g${g.id}`}
                  className="chat-item"
                  onClick={() => {
                    upsertChat(g);
                    closeSearch();
                    navigate(`/c/${g.id}`);
                  }}
                >
                  <Avatar id={g.id} name={g.title} fileId={g.avatarFileId} />
                  <div className="chat-item-body">
                    <div className="chat-item-top">
                      <span className="chat-item-title">
                        {kind === 'channel' ? <Megaphone size={14} className="title-icon" /> : <Users size={14} className="title-icon" />}
                        {g.title}
                      </span>
                    </div>
                    <div className="chat-item-bottom">
                      <span className="chat-item-preview">
                        @{g.publicUsername} ·{' '}
                        {kind === 'channel' ? t.sidebar.subscribersShort(g.memberCount) : t.sidebar.membersShort(g.memberCount)}
                      </span>
                    </div>
                  </div>
                </button>
                  ))}
                </div>
              );
            })}
            {found.length > 0 && <div className="list-section">{t.search.messages}</div>}
            {found.map((m) => {
              const c = chatsMap[m.chatId];
              const peer = c?.peer;
              return (
                <button
                  key={`m${m.id}`}
                  className="chat-item"
                  onClick={() => {
                    setPendingJump({ chatId: m.chatId, messageId: m.id });
                    closeSearch();
                    navigate(m.threadId ? `/c/${m.chatId}/t/${m.threadId}` : `/c/${m.chatId}`);
                  }}
                >
                  <Avatar
                    id={c?.type === 'private' && peer ? peer.id : m.chatId}
                    name={c?.title ?? '?'}
                    fileId={c?.type === 'private' ? peer?.avatarFileId : c?.avatarFileId}
                    saved={c?.type === 'private' && peer?.id === meId}
                  />
                  <div className="chat-item-body">
                    <div className="chat-item-top">
                      <span className="chat-item-title">{c ? <ChatTitle chat={c} /> : ''}</span>
                      <span className="chat-item-time">{chatListTime(m.createdAt)}</span>
                    </div>
                    <div className="chat-item-bottom">
                      <span className="chat-item-preview">
                        {m.senderId === meId && c?.type !== 'channel' && !(c?.type === 'private' && c.peer?.id === meId) ? (
                          <span className="sender">{t.common.you}: </span>
                        ) : (
                          m.sender && c?.type === 'group' && <span className="sender">{m.sender.firstName || m.sender.username}: </span>
                        )}
                        {marked(messagePreview(m), query.trim(), `m${m.id}`)}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
            {searchPage?.incomplete && <p className="list-hint">{t.enhance.partial}</p>}
            {searchPage?.hasMore && <button className="btn text block" disabled={moreBusy} onClick={async () => {
              const page = searchPage, searchUrl = messageUrl, version = searchVersion.current; setMoreBusy(true);
              try { const r = await get<MessageSearchResult>(`${searchUrl}&before=${page.nextBefore}`);
                if (version === searchVersion.current) { setSearchPage(r); setFound(old => [...old, ...r.messages]); }
              } catch(e) { if (version === searchVersion.current) toastError(e); }
              finally { if (version === searchVersion.current) setMoreBusy(false); }
            }}>{t.enhance.continueSearch}</button>}
            {(directoryPending || messagesPending || moreBusy) && <div className="list-hint" role="status">{t.common.loading}</div>}
            {(directoryFailed || messagesFailed) && (
              <div className="list-hint" role="alert">
                {directoryFailed && <div>{t.search.directoryFailed}</div>}
                {messagesFailed && <div>{t.search.messagesFailed}</div>}
                <button className="btn text block" onClick={() => setRetry(n => n + 1)}>{t.search.retry}</button>
              </div>
            )}
            {!directoryPending && !directoryFailed && searchPage && !local.length &&
              !result?.users.length && !result?.groups.length && !found.length && !searchPage.hasMore && (
              <div className="list-hint">{t.common.nothingFound}</div>
            )}
          </>
        )}
      </div>
      )}

      {callLink && <NewCallLinkModal onClose={() => setCallLink(false)} />}
      {fabMenu && (
        <ContextMenu
          x={fabMenu.x}
          y={fabMenu.y}
          onClose={() => setFabMenu(null)}
          items={[
            { label: t.sidebar.newGroup, icon: <Users size={18} />, onClick: () => ui.setSidebar('newGroup') },
            { label: t.sidebar.newChannel, icon: <Megaphone size={18} />, onClick: () => ui.setSidebar('newChannel') },
            { label: t.sidebar.newCall, icon: <Phone size={18} />, onClick: () => setCallLink(true) },
            { label: t.sidebar.readAll, icon: <CheckCheck size={18} />, onClick: () => void readAllChats() },
            { label: t.sidebar.edit, icon: <Pencil size={18} />, onClick: () => setEditing(true) },
            {
              label: t.sidebar.newMessage,
              icon: <Search size={18} />,
              onClick: () => setSearchFocused(true),
            },
          ]}
        />
      )}
    </>
  );
}

/** «Изменить»: the pinned chats come first and are carried by their grip; a pin button pins or unpins any chat. */
function EditList({ chats, meId }: { chats: ChatDTO[]; meId: number }) {
  const pinned = chats.filter((c) => c.pinnedAt);
  const rest = chats.filter((c) => !c.pinnedAt);
  const byId = new Map(chats.map((c) => [c.id, c]));

  async function reorder(ids: number[]) {
    try {
      const list = await post<ChatDTO[]>('/api/chats/pins/order', { ids });
      list.forEach(upsertChat);
    } catch (e) {
      toastError(e);
      throw e;
    }
  }

  return (
    <>
      <div className="edit-hint">{t.sidebar.editHint(MAX_PINNED_CHATS)}</div>
      {pinned.length > 0 && <div className="list-section">{t.sidebar.pinnedChats}</div>}
      <Sortable
        ids={pinned.map((c) => c.id)}
        onReorder={reorder}
        render={(id, { handle, dragging }) => <EditRow chat={byId.get(id)!} meId={meId} handle={handle} dragging={dragging} />}
      />
      {pinned.length > 0 && rest.length > 0 && <div className="list-section">{t.sidebar.otherChats}</div>}
      {rest.map((c) => (
        <EditRow key={c.id} chat={c} meId={meId} />
      ))}
    </>
  );
}

function EditRow({ chat, meId, handle, dragging }: { chat: ChatDTO; meId: number; handle?: DragHandleProps; dragging?: boolean }) {
  const peer = chat.peer;
  const saved = chat.type === 'private' && peer?.id === meId;
  const pinned = !!chat.pinnedAt;
  return (
    <div className={`chat-item edit-row${dragging ? ' lifted' : ''}`}>
      <button
        className={`edit-pin${pinned ? ' on' : ''}`}
        onClick={() => void pinChat(chat.id, !pinned)}
        aria-label={pinned ? t.folders.unpin : t.folders.pin}
        title={pinned ? t.folders.unpin : t.folders.pin}
      >
        <Pin size={17} />
      </button>
      <Avatar
        id={chat.type === 'private' && peer ? peer.id : chat.id}
        name={chat.title}
        fileId={chat.type === 'private' ? peer?.avatarFileId : chat.avatarFileId}
        saved={saved}
      />
      <div className="chat-item-body">
        <div className="chat-item-top">
          <span className="chat-item-title">
            <ChatTitle chat={chat} />
          </span>
        </div>
        <div className="chat-item-bottom">
          <span className="chat-item-preview">{messagePreview(chat.lastMessage)}</span>
        </div>
      </div>
      {handle && <DragGrip handle={handle} />}
    </div>
  );
}

const ChatItem = memo(function ChatItem({
  chat,
  active,
  meId,
  onOpen,
}: {
  chat: ChatDTO;
  active: boolean;
  meId: number;
  onOpen: (chatId: number) => void;
}) {
  // only what this row shows: its peer and the name of who is typing, not every user and every chat
  const livePeer = useStore((s) => (chat.peer ? s.users[chat.peer.id] : undefined));
  const typerName = useStore((s) => {
    const now = Date.now();
    const id = Object.entries(s.typing[chat.id] ?? {}).find(([uid, until]) => until > now && Number(uid) !== meId)?.[0];
    if (id === undefined) return null;
    const u = s.users[Number(id)];
    return u ? u.firstName || u.username : '';
  });
  const typerAction = useStore((s) => {
    const now = Date.now();
    const id = Object.entries(s.typing[chat.id] ?? {}).find(([uid, until]) => until > now && Number(uid) !== meId)?.[0];
    return id === undefined ? undefined : s.typingAction[chat.id]?.[Number(id)];
  });
  const draft = useStore((s) => s.drafts[draftKey(chat.id)]);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [muteAt, setMuteAt] = useState<{ x: number; y: number } | null>(null);
  const [confirm, setConfirm] = useState<'clear' | 'leave' | 'delete' | null>(null);
  const [foldersOpen, setFoldersOpen] = useState(false);
  const hasFolders = useStore((s) => s.folders.length > 0);
  const navigate = useNavigate();
  const press = useLongPress((x, y) => setMenu({ x, y }));
  // a swipe to the right pins, a swipe to the left shows "archive" and "delete" (a long one archives at once)
  const swipeRef = useRef<HTMLDivElement>(null);
  const canPin = !chat.archived;
  useSwipeRow(swipeRef, {
    onRight: canPin ? () => void pinChat(chat.id, !chat.pinnedAt) : null,
    rightCount: 2,
    onFullLeft: () => void archiveChat(chat.id, !chat.archived),
  });

  const peer = chat.peer ? (livePeer ?? chat.peer) : null;
  const saved = chat.type === 'private' && peer?.id === meId;
  const last = chat.lastMessage;
  const mine = last && last.senderId === meId && last.kind !== 'service';
  let preview: React.ReactNode = messagePreview(last);
  // our own typing on another device is not news (typerName leaves it out)
  if (typerName !== null) {
    preview = (
      <span className="accent">
        {chat.type === 'group' && typerName ? t.sidebar.userTypingAction(typerName, typerAction) : t.sidebar.typingAction(typerAction)}
      </span>
    );
  } else if (draft && !active) {
    preview = (
      <>
        <span className="draft">{t.extras.draft} </span>
        {stripFormatting(draft).replace(/\s+/g, ' ')}
      </>
    );
  } else if (chat.type === 'channel') {
    // channel posts have no visible author
  } else if (last && last.kind !== 'service' && chat.type === 'group') {
    const who = mine ? t.common.you : last.sender ? last.sender.firstName || last.sender.username : '';
    if (who) preview = (<><span className="sender">{who}: </span>{preview}</>);
  } else if (mine && !saved) {
    preview = (<><span className="sender">{t.common.you}: </span>{preview}</>);
  }

  const items: MenuItem[] = [];
  if (chat.unreadCount > 0 || chat.markedUnread) {
    items.push({
      label: t.sidebar.markRead,
      icon: <CheckCheck size={18} />,
      onClick: () => {
        if (chat.markedUnread) void setMarkedUnread(chat.id, false);
        if (last && chat.unreadCount > 0) post(`/api/chats/${chat.id}/read`, { messageId: last.id }).then(() => fetchChat(chat.id)).catch(toastError);
      },
    });
  } else if (chat.me.isMember) {
    items.push({ label: t.sidebar.markUnread, icon: <CircleDot size={18} />, onClick: () => void setMarkedUnread(chat.id, true) });
  }
  if (!chat.archived) {
    items.push(
      chat.pinnedAt
        ? { label: t.folders.unpin, icon: <PinOff size={18} />, onClick: () => void pinChat(chat.id, false) }
        : { label: t.folders.pin, icon: <Pin size={18} />, onClick: () => void pinChat(chat.id, true) },
    );
  }
  items.push(
    chat.archived
      ? { label: t.folders.unarchive, icon: <ArchiveRestore size={18} />, onClick: () => void archiveChat(chat.id, false) }
      : { label: t.folders.toArchive, icon: <Archive size={18} />, onClick: () => void archiveChat(chat.id, true) },
  );
  if (hasFolders) items.push({ label: t.folders.addToFolder, icon: <FolderPlus size={18} />, onClick: () => setFoldersOpen(true) });
  items.push(
    chat.me.notificationsMuted
      ? { label: t.sidebar.unmuteNotifications, icon: <Bell size={18} />, onClick: () => void setNotifications(chat.id, false) }
      : { label: t.sidebar.muteNotifications, icon: <BellOff size={18} />, onClick: () => setMuteAt(menu) },
  );
  items.push({ label: t.sidebar.clearHistory, icon: <Eraser size={18} />, onClick: () => setConfirm('clear') });
  if (chat.type === 'private') {
    items.push({ label: t.sidebar.deleteChat, icon: <Trash2 size={18} />, danger: true, onClick: () => setConfirm('delete') });
  } else {
    items.push({
      label: chat.type === 'channel' ? t.sidebar.leaveChannel : t.sidebar.leaveGroup,
      icon: <Trash2 size={18} />,
      danger: true,
      onClick: () => setConfirm('leave'),
    });
  }

  return (
    <>
      <div className="chat-swipe" data-pinned={chat.pinnedAt ? true : undefined} ref={swipeRef} data-chat={chat.id}>
        {canPin && (
          <div className="sw-pin">
            <span>
              {chat.pinnedAt ? <PinOff size={24} /> : <Pin size={24} />}
              <small>{chat.pinnedAt ? t.folders.swipeUnpin : t.folders.swipePin}</small>
            </span>
          </div>
        )}
        <div className="sw-actions">
          <button className="sw-btn archive" onClick={() => void archiveChat(chat.id, !chat.archived)}>
            {chat.archived ? <ArchiveRestore size={22} /> : <Archive size={22} />}
            <small>{chat.archived ? t.folders.swipeUnarchive : t.folders.swipeArchive}</small>
          </button>
          <button className="sw-btn delete" onClick={() => setConfirm(chat.type === 'private' ? 'delete' : 'leave')}>
            <Trash2 size={22} />
            <small>{chat.type === 'private' ? t.folders.swipeDelete : t.folders.swipeLeave}</small>
          </button>
        </div>
        <div className="sw-front">
          <button className={`chat-item chat-row${active ? ' active' : ''}`} aria-current={active ? 'page' : undefined} onClick={() => onOpen(chat.id)} {...press}>
            <Avatar
              id={chat.type === 'private' && peer ? peer.id : chat.id}
              name={chat.title}
              fileId={chat.type === 'private' ? peer?.avatarFileId : chat.avatarFileId}
              online={chat.type === 'private' && !saved && peer?.online}
              saved={saved}
              size={58}
            />
            <div className="chat-item-body">
              <div className="chat-item-top">
                <span className="chat-item-title">
                  {chat.type === 'group' && <Users size={14} className="title-icon" />}
                  {chat.type === 'channel' && <Megaphone size={14} className="title-icon" />}
                  {!saved && chat.type === 'private' ? <UserName user={peer} name={chat.title} botTag={false} /> : chat.title}
                  {chat.me.notificationsMuted && <BellOff size={13} className="muted-icon" />}
                </span>
                {mine && !saved && chat.type !== 'channel' && (
                  <span className="read-mark">
                    {chat.othersReadId >= last!.id ? <CheckCheck size={16} /> : <Check size={16} />}
                  </span>
                )}
                {last && <span className="chat-item-time">{chatListTime(last.createdAt)}</span>}
                {chat.pinnedAt && !chat.unreadCount && !chat.unreadMentions.length && <Pin size={14} className="muted-icon pin-mark" />}
              </div>
              <div className="chat-item-bottom">
                <span className="chat-item-preview">{preview}</span>
                {chat.unreadMentions.length > 0 && <span className="badge mention">@</span>}
                {chat.unreadCount > 0 && (
                  <span className={`badge${chat.me.notificationsMuted ? ' muted' : ''}`}>
                    {chat.unreadCount > 999 ? '999+' : chat.unreadCount}
                  </span>
                )}
                {chat.unreadCount === 0 && chat.markedUnread && <span className={`badge unread-dot${chat.me.notificationsMuted ? ' muted' : ''}`} />}
              </div>
            </div>
          </button>
        </div>
      </div>
      {menu && <ContextMenu x={menu.x} y={menu.y} items={items} onClose={() => setMenu(null)} />}
      {muteAt && <MuteMenu chatId={chat.id} x={muteAt.x} y={muteAt.y} onClose={() => setMuteAt(null)} />}
      {foldersOpen && <ChatFoldersModal chat={chat} onClose={() => setFoldersOpen(false)} />}
      {confirm === 'clear' && <ClearHistoryModal chat={chat} onClose={() => setConfirm(null)} />}
      {confirm === 'delete' && <DeleteChatModal chat={chat} onClose={() => setConfirm(null)} />}
      {confirm === 'leave' && (
        <Confirm
          title={chat.type === 'channel' ? t.sidebar.leaveChannel : t.sidebar.leaveGroup}
          text={chat.type === 'channel' ? t.sidebar.leaveChannelConfirm(chat.title) : t.sidebar.leaveConfirm(chat.title)}
          confirmLabel={chat.type === 'channel' ? t.sidebar.leaveChannel : t.sidebar.leave}
          danger
          onClose={() => setConfirm(null)}
          onConfirm={async () => {
            try {
              await post(`/api/chats/${chat.id}/leave`);
              if (active) navigate('/');
            } catch (e) {
              toastError(e);
            }
          }}
        />
      )}
    </>
  );
});
