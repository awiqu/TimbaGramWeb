import type { ChatDTO, MessageDTO, MessageSearchResult, SearchResult } from '@timba/shared';
import { ArrowLeft, Bell, BellOff, Check, CheckCheck, Eraser, Megaphone, Menu, Pencil, Search, Trash2, Users, X } from 'lucide-react';
import { memo, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { get, post } from '../lib/api';
import { chatListTime, fullName, messagePreview } from '../lib/format';
import { fetchChat, setNotifications, setPendingJump, toastError, ui, upsertChat, useStore } from '../store';
import NewChannel from './NewChannel';
import NewGroup from './NewGroup';
import Settings from './Settings';
import { Avatar, Confirm, ContextMenu, type MenuItem, useLongPress } from './ui';
import { t } from '../strings';

export default function Sidebar({ activeChatId }: { activeChatId: number | null }) {
  const view = useStore((s) => s.sidebar);
  return (
    <aside className="sidebar">
      {view === 'chats' && <ChatsView activeChatId={activeChatId} />}
      {view === 'newGroup' && <NewGroup />}
      {view === 'newChannel' && <NewChannel />}
      {view !== 'chats' && view !== 'newGroup' && view !== 'newChannel' && <Settings />}
    </aside>
  );
}

function ChatsView({ activeChatId }: { activeChatId: number | null }) {
  const chatsMap = useStore((s) => s.chats);
  const loaded = useStore((s) => s.chatsLoaded);
  const meId = useStore((s) => s.me?.id);
  const [query, setQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [result, setResult] = useState<SearchResult | null>(null);
  const [found, setFound] = useState<MessageDTO[]>([]);
  const [fabMenu, setFabMenu] = useState<{ x: number; y: number } | null>(null);
  const navigate = useNavigate();

  const chats = useMemo(
    () =>
      Object.values(chatsMap)
        .filter((c) => c.me.isMember)
        .sort((a, b) => b.lastActivityAt - a.lastActivityAt),
    [chatsMap],
  );

  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setResult(null);
      setFound([]);
      return;
    }
    const timer = setTimeout(() => {
      get<SearchResult>(`/api/search?q=${encodeURIComponent(q)}`)
        .then(setResult)
        .catch(() => {});
      get<MessageSearchResult>(`/api/search/messages?q=${encodeURIComponent(q)}`)
        .then((r) => setFound(r.messages))
        .catch(() => {});
    }, 250);
    return () => clearTimeout(timer);
  }, [query]);

  const q = query.trim().toLowerCase().replace(/^@/, '');
  const local = q
    ? chats.filter(
        (c) =>
          c.title.toLowerCase().includes(q) ||
          c.peer?.username.toLowerCase().includes(q) ||
          c.publicUsername?.toLowerCase().includes(q),
      )
    : chats;

  const localIds = new Set(local.map((c) => c.id));
  const peerIds = new Set(local.map((c) => c.peer?.id).filter(Boolean));

  const openUser = async (userId: number) => {
    try {
      const c = await post<ChatDTO>('/api/chats/private', { userId });
      upsertChat(c);
      setQuery('');
      navigate(`/c/${c.id}`);
    } catch (e) {
      toastError(e);
    }
  };

  const searching = searchFocused || !!q;

  return (
    <>
      <div className="side-head">
        {searching ? (
          <button
            className="icon-btn"
            onClick={() => {
              setQuery('');
              setSearchFocused(false);
              (document.activeElement as HTMLElement | null)?.blur();
            }}
          >
            <ArrowLeft size={22} />
          </button>
        ) : (
          <button className="icon-btn" onClick={() => ui.setSidebar('settings')} aria-label={t.sidebar.menu}>
            <Menu size={22} />
          </button>
        )}
        <div className="search-box">
          <Search size={18} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onFocus={() => setSearchFocused(true)}
            onBlur={() => !query && setSearchFocused(false)}
            placeholder={t.sidebar.search}
          />
          {query && (
            <button className="icon-btn small" onClick={() => setQuery('')}>
              <X size={16} />
            </button>
          )}
        </div>
      </div>

      <div className="chat-list scroll">
        {!loaded && <div className="list-hint">{t.common.loading}</div>}
        {loaded && !q && chats.length === 0 && (
          <div className="list-hint">
            {t.sidebar.emptyTitle}
            <br />
            {t.sidebar.emptyHint}
          </div>
        )}
        {local.map((c) => (
          <ChatItem key={c.id} chat={c} active={c.id === activeChatId} meId={meId!} onOpen={() => { setQuery(''); navigate(`/c/${c.id}`); }} />
        ))}

        {q && result && (
          <>
            {result.users.filter((u) => !peerIds.has(u.id)).length > 0 && <div className="list-section">{t.sidebar.users}</div>}
            {result.users
              .filter((u) => !peerIds.has(u.id))
              .map((u) => (
                <button key={`u${u.id}`} className="chat-item" onClick={() => openUser(u.id)}>
                  <Avatar id={u.id} name={fullName(u)} fileId={u.avatarFileId} online={u.online} />
                  <div className="chat-item-body">
                    <div className="chat-item-top">
                      <span className="chat-item-title">{u.id === meId ? t.common.savedMessages : fullName(u)}</span>
                    </div>
                    <div className="chat-item-bottom">
                      <span className="chat-item-preview accent">@{u.username}</span>
                    </div>
                  </div>
                </button>
              ))}
            {(['group', 'channel'] as const).map((kind) => {
              const list = result.groups.filter((g) => !localIds.has(g.id) && g.type === kind);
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
                    setQuery('');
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
                    setQuery('');
                    navigate(`/c/${m.chatId}`);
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
                      <span className="chat-item-title">{c?.title ?? ''}</span>
                      <span className="chat-item-time">{chatListTime(m.createdAt)}</span>
                    </div>
                    <div className="chat-item-bottom">
                      <span className="chat-item-preview">
                        {m.sender && c?.type === 'group' && <span className="sender">{m.sender.firstName || m.sender.username}: </span>}
                        {messagePreview(m)}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
            {!local.length && !result.users.length && !result.groups.length && !found.length && (
              <div className="list-hint">{t.common.nothingFound}</div>
            )}
          </>
        )}
      </div>

      {!searching && (
        <button
          className="fab"
          aria-label={t.sidebar.newChat}
          onClick={(e) => {
            const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
            setFabMenu({ x: r.left - 150, y: r.top - 150 });
          }}
        >
          <Pencil size={22} />
        </button>
      )}
      {fabMenu && (
        <ContextMenu
          x={fabMenu.x}
          y={fabMenu.y}
          onClose={() => setFabMenu(null)}
          items={[
            { label: t.sidebar.newGroup, icon: <Users size={18} />, onClick: () => ui.setSidebar('newGroup') },
            { label: t.sidebar.newChannel, icon: <Megaphone size={18} />, onClick: () => ui.setSidebar('newChannel') },
            {
              label: t.sidebar.newMessage,
              icon: <Search size={18} />,
              onClick: () => {
                setSearchFocused(true);
                setTimeout(() => document.querySelector<HTMLInputElement>('.search-box input')?.focus(), 50);
              },
            },
          ]}
        />
      )}
    </>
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
  onOpen: () => void;
}) {
  const typing = useStore((s) => s.typing[chat.id]);
  const users = useStore((s) => s.users);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [confirm, setConfirm] = useState<'clear' | 'leave' | null>(null);
  const navigate = useNavigate();
  const press = useLongPress((x, y) => setMenu({ x, y }));

  const peer = chat.peer ? (users[chat.peer.id] ?? chat.peer) : null;
  const saved = chat.type === 'private' && peer?.id === meId;
  const last = chat.lastMessage;
  const mine = last && last.senderId === meId && last.kind !== 'service';
  const typers = Object.entries(typing ?? {})
    .filter(([, until]) => until > Date.now())
    .map(([id]) => users[Number(id)]);

  let preview: React.ReactNode = messagePreview(last);
  if (typers.length) {
    preview = (
      <span className="accent">
        {chat.type === 'group' && typers[0] ? t.sidebar.userTyping(typers[0].firstName || typers[0].username) : t.sidebar.typing}
      </span>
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
  if (chat.unreadCount > 0) {
    items.push({
      label: t.sidebar.markRead,
      icon: <CheckCheck size={18} />,
      onClick: () => last && post(`/api/chats/${chat.id}/read`, { messageId: last.id }).then(() => fetchChat(chat.id)).catch(toastError),
    });
  }
  items.push(
    chat.me.notificationsMuted
      ? { label: t.sidebar.unmuteNotifications, icon: <Bell size={18} />, onClick: () => void setNotifications(chat.id, false) }
      : { label: t.sidebar.muteNotifications, icon: <BellOff size={18} />, onClick: () => void setNotifications(chat.id, true) },
  );
  items.push({ label: t.sidebar.clearHistory, icon: <Eraser size={18} />, onClick: () => setConfirm('clear') });
  if (chat.type !== 'private') {
    items.push({
      label: chat.type === 'channel' ? t.sidebar.leaveChannel : t.sidebar.leaveGroup,
      icon: <Trash2 size={18} />,
      danger: true,
      onClick: () => setConfirm('leave'),
    });
  }

  return (
    <>
      <button className={`chat-item${active ? ' active' : ''}`} onClick={onOpen} {...press}>
        <Avatar
          id={chat.type === 'private' && peer ? peer.id : chat.id}
          name={chat.title}
          fileId={chat.type === 'private' ? peer?.avatarFileId : chat.avatarFileId}
          online={chat.type === 'private' && !saved && peer?.online}
          saved={saved}
        />
        <div className="chat-item-body">
          <div className="chat-item-top">
            <span className="chat-item-title">
              {chat.type === 'group' && <Users size={14} className="title-icon" />}
              {chat.type === 'channel' && <Megaphone size={14} className="title-icon" />}
              {chat.title}
              {chat.me.notificationsMuted && <BellOff size={13} className="muted-icon" />}
            </span>
            {mine && !saved && chat.type !== 'channel' && (
              <span className="read-mark">
                {chat.othersReadId >= last!.id ? <CheckCheck size={16} /> : <Check size={16} />}
              </span>
            )}
            {last && <span className="chat-item-time">{chatListTime(last.createdAt)}</span>}
          </div>
          <div className="chat-item-bottom">
            <span className="chat-item-preview">{preview}</span>
            {chat.unreadMentions.length > 0 && <span className="badge mention">@</span>}
            {chat.unreadCount > 0 && (
              <span className={`badge${chat.me.notificationsMuted ? ' muted' : ''}`}>
                {chat.unreadCount > 999 ? '999+' : chat.unreadCount}
              </span>
            )}
          </div>
        </div>
      </button>
      {menu && <ContextMenu x={menu.x} y={menu.y} items={items} onClose={() => setMenu(null)} />}
      {confirm === 'clear' && (
        <Confirm
          title={t.sidebar.clearHistory}
          text={t.sidebar.clearHistoryText}
          confirmLabel={t.sidebar.clear}
          danger
          onClose={() => setConfirm(null)}
          onConfirm={async () => {
            try {
              upsertChat(await post<ChatDTO>(`/api/chats/${chat.id}/clear`));
              useStore.setState((s) => ({ messages: { ...s.messages, [chat.id]: { items: [], hasMore: false, hasNewer: false, loading: false, loaded: true } } }));
            } catch (e) {
              toastError(e);
            }
          }}
        />
      )}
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
