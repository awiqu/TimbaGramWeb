import { ChannelGiftAttachment, GiftChatButton } from './gifts/Gifts';
import { SavedBar, SavedMetaModal } from './SavedMessages';
import type { ChatDTO, CoinReactionSummary, CoinReactionsEvent, FileDTO, JoinResult, MessageDTO } from '@timba/shared';
import { EV, READERS_DAYS, READERS_MAX_MEMBERS, hasAdminPermission } from '@timba/shared';
import {
  ArrowDown,
  ArrowLeft,
  AtSign,
  Bell,
  BellOff,
  CheckSquare,
  CircleStop,
  Eye,
  Copy,
  Forward,
  Info,
  Link2,
  UserPlus,
  Pencil,
  Phone,
  Pin,
  PinOff,
  Reply,
  Search,
  Trash2,
  Undo2,
  Upload,
  Video,
  X,
  AlarmClock,
  MessageCircleReply,
  Bookmark,
} from 'lucide-react';
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { del, get, post } from '../lib/api';
import { copyText } from '../lib/clipboard';
import { mergeCoinReactionSummary } from '../lib/coinReactions';
import { chatMembersLabel, dayLabel, fullName, isSameDay, lastSeen, messagePreview, timeHM } from '../lib/format';
import { startCall } from '../lib/call';
import { joinGroupCall } from '../lib/groupCall';
import { getSocket, watchChat } from '../lib/socket';
import { useSwipeBack } from '../lib/swipeBack';
import {
  addMessage,
  consumeMention,
  draftKey,
  feedKey,
  fetchChat,
  loadAround,
  loadMessages,
  loadNewer,
  markRead,
  react,
  removeMessages,
  setBlocked,
  setDraft,
  setNotifications,
  setPendingJump,
  toast,
  toastError,
  ui,
  upsertChat,
  useStore,
} from '../store';
import Composer, { type ComposerHandle } from './Composer';
import ForwardDialog from './ForwardDialog';
import { GroupCallBanner } from './GroupCallScreen';
import MediaViewer, { type ViewerMeta } from './MediaViewer';
import MessageBubble from './MessageBubble';
import { pollVoted, retractVote, stopPoll } from './Poll';
import { QuickReactions, ReactorsModal } from './Reactions';
import { ReadersModal } from './Readers';
import ChatSearch from './ChatSearch';
import { MuteMenu } from './MuteMenu';
import { ScheduleModal } from './Scheduled';
import { Avatar, Confirm, ContextMenu, type MenuItem, Modal, Spinner } from './ui';
import { BotIntro } from './BotKeyboard';
import { t } from '../strings';
import { UserName } from './UserName';
import { RequestsModal } from './Invites';

export default function ChatView({ chatId, threadId }: { chatId: number; threadId?: number }) {
  const chat = useStore((s) => s.chats[chatId]);
  const [missing, setMissing] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    watchChat(chatId);
    if (!useStore.getState().chats[chatId]) {
      fetchChat(chatId).then((c) => !c && setMissing(true));
    }
  }, [chatId]);

  if (missing) {
    return (
      <div className="empty-main">
        <div className="empty-pill">{t.chat.notFound}</div>
        <button className="btn text" onClick={() => navigate('/')}>
          {t.chat.toChatList}
        </button>
      </div>
    );
  }
  if (!chat) {
    return (
      <div className="empty-main">
        <Spinner />
      </div>
    );
  }
  return <ChatInner key={threadId ?? 0} chat={chat} threadId={threadId} />;
}

/** A chat's feed, or (with threadId) the comments under one of its channel posts. */
function ChatInner({ chat, threadId }: { chat: ChatDTO; threadId?: number }) {
  const chatId = chat.id;
  const inThread = !!threadId;
  const [savedMeta, setSavedMeta] = useState<MessageDTO | null>(null);
  const me = useStore((s) => s.me)!;
  const msgs = useStore((s) => s.messages[feedKey(chatId, threadId)]);
  const pendingJump = useStore((s) => s.pendingJump);
  const users = useStore((s) => s.users);
  const typing = useStore((s) => s.typing[chatId]);
  const typingAction = useStore((s) => s.typingAction[chatId]);
  const navigate = useNavigate();

  const [reply, setReply] = useState<MessageDTO | null>(null);
  const [editing, setEditing] = useState<MessageDTO | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [menu, setMenu] = useState<{ x: number; y: number; msg: MessageDTO } | null>(null);
  const [remindMsg, setRemindMsg] = useState<MessageDTO | null>(null);
  const [forwardIds, setForwardIds] = useState<number[] | null>(null);
  const [deleteIds, setDeleteIds] = useState<number[] | null>(null);
  const [viewer, setViewer] = useState<{ files: FileDTO[]; index: number; meta: ViewerMeta[] } | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [showDown, setShowDown] = useState(false);
  const [opening, setOpening] = useState<'pending' | 'loading' | 'ready' | 'error'>('pending');
  const [unreadMessageId, setUnreadMessageId] = useState<number>();
  const [goLatest, setGoLatest] = useState(false);
  const [pinIndex, setPinIndex] = useState(0);
  const [stopPollMsg, setStopPollMsg] = useState<MessageDTO | null>(null);
  const [reactorsMsg, setReactorsMsg] = useState<MessageDTO | null>(null);
  const [readersMsg, setReadersMsg] = useState<MessageDTO | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [muteAt, setMuteAt] = useState<{ x: number; y: number } | null>(null);
  // a tapped #hashtag opens the search with it
  const [searchSeed, setSearchSeed] = useState<{ q: string; n: number }>({ q: '', n: 0 });
  const [requestsOpen, setRequestsOpen] = useState(false);
  const [highlight, setHighlight] = useState('');

  const scrollRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<ComposerHandle>(null);
  const [firstUnreadAfter] = useState(() => chat.unreadCount > 0 && !inThread ? chat.lastReadId : null);
  const didInitialScroll = useRef(false);
  const jumpingUntil = useRef(0);
  const newerAnchor = useRef<{ row: Element; offset: number } | null>(null);
  const dragDepth = useRef(0);

  const items = msgs?.items ?? [];
  const showHistory = opening === 'ready' || (opening === 'error' && msgs?.loaded);
  const selectionMode = selected.size > 0;
  const peer = chat.peer ? (users[chat.peer.id] ?? chat.peer) : null;
  const saved = chat.type === 'private' && peer?.id === me.id;
  const isGroup = chat.type === 'group';
  const impersonating = useStore((s) => !!s.me?.impersonator);
  const isChannel = chat.type === 'channel';
  // comments look like a group: authors with names and avatars
  const groupView = isGroup || inThread;
  const channelView = isChannel && !inThread;
  const superGroup = hasAdminPermission(me, 'supergroup');
  const canWrite = inThread ? chat.commentsEnabled && (chat.me.isMember || superGroup) : chat.me.canSend;
  // the header's call buttons: a person (not a bot or "Избранное") or a group we are in
  const canCall =
    !impersonating && ((chat.type === 'private' && !!peer && !peer.isBot && !saved) || (isGroup && chat.me.isMember));
  // a bot: «Запустить» in an empty chat (or when a link asked to start it with a parameter), the keyboard it asked for
  const botPeer = chat.type === 'private' && peer?.isBot ? peer : null;
  const botStart = useStore((s) => s.botStart);
  const startPayload = botStart?.chatId === chatId ? botStart.payload : '';
  const needsStart = !!botPeer && !inThread && (!chat.lastMessage || botStart?.chatId === chatId);
  const forceMsgId = !inThread && chat.keyboard?.type === 'force_reply' ? chat.keyboard.messageId : 0;
  const forcedFor = useRef(0);
  const call = (video: boolean) => {
    if (isGroup) void joinGroupCall({ chatId }, { video });
    else if (peer) void startCall(peer, video);
  };

  // the post the comments belong to
  const [fetchedPost, setFetchedPost] = useState<MessageDTO | null>(null);
  const liveThreadCoins = useRef<CoinReactionSummary | undefined>(undefined);
  const storedPost = useStore((s) =>
    threadId ? s.messages[chatId]?.items.find((m) => m.id === threadId) ?? (s.chats[chatId]?.lastMessage?.id === threadId ? s.chats[chatId]!.lastMessage : null) : null,
  );
  const updateThreadCoinReactions = useCallback((update: CoinReactionSummary) => {
    liveThreadCoins.current = mergeCoinReactionSummary(liveThreadCoins.current, update);
    setFetchedPost(post => post?.coinReactions
      ? { ...post, coinReactions: mergeCoinReactionSummary(post.coinReactions, update) }
      : post);
  }, []);
  useEffect(() => {
    if (!threadId) return;
    let request = 0;
    const loadPost = () => {
      const current = ++request;
      liveThreadCoins.current = undefined;
      get<MessageDTO>(`/api/messages/${threadId}`).then(post => {
        if (current !== request) return;
        setFetchedPost({ ...post, coinReactions: post.coinReactions && mergeCoinReactionSummary(liveThreadCoins.current, post.coinReactions) });
      }).catch(error => { if (current === 1 && current === request) toastError(error); });
    };
    const onReaction = (event: CoinReactionsEvent) => {
      if (event.messageId !== threadId) return;
      updateThreadCoinReactions({
        ...event.coinReactions, mine: event.userId === me.id ? event.userTotal : undefined,
      });
    };
    const socket = getSocket();
    socket?.on('connect', loadPost);
    socket?.on(EV.coinReactions, onReaction);
    loadPost();
    return () => {
      request++;
      socket?.off('connect', loadPost);
      socket?.off(EV.coinReactions, onReaction);
    };
  }, [threadId, me.id, updateThreadCoinReactions]);
  const threadPost = storedPost ?? fetchedPost;

  useEffect(() => {
    if (opening !== 'pending' || msgs?.loading) return;
    setOpening('loading');
    const unreadCursor = pendingJump?.chatId === chatId ? null : firstUnreadAfter;
    const request = unreadCursor !== null
      ? loadAround(chatId, { id: Math.max(1, unreadCursor) })
      : loadMessages(chatId, false, threadId);
    void request.then(() => {
      if (unreadCursor !== null) {
        const first = useStore.getState().messages[chatId]?.items.find((m) => m.id > unreadCursor && (m.article || m.senderId !== me.id));
        setUnreadMessageId(first?.id);
      }
      setOpening('ready');
    }, () => setOpening('error'));
  }, [opening, msgs?.loading, firstUnreadAfter, pendingJump, chatId, threadId, me.id]);

  useEffect(() => {
    const onTag = (e: Event) => {
      setSearchSeed((s) => ({ q: (e as CustomEvent<string>).detail, n: s.n + 1 }));
      setSearchOpen(true);
    };
    window.addEventListener('tg-hashtag', onTag);
    return () => window.removeEventListener('tg-hashtag', onTag);
  }, []);

  // Ctrl+F searches in the open chat (on a computer, when nothing is open over it)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.code !== 'KeyF') return;
      if (window.matchMedia('(pointer: coarse)').matches || document.querySelector('.modal-backdrop, .ctx-menu')) return;
      e.preventDefault();
      setSelected(new Set());
      if (searchOpen) document.querySelector<HTMLInputElement>('.search-head input')?.focus();
      else setSearchOpen(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [searchOpen]);

  // edit via ArrowUp from composer
  useEffect(() => {
    const onEdit = (e: Event) => {
      const m = (e as CustomEvent<MessageDTO>).detail;
      if (m.chatId === chatId) startEdit(m);
    };
    window.addEventListener('tg-edit', onEdit);
    return () => window.removeEventListener('tg-edit', onEdit);
  });

  useLayoutEffect(() => {
    if (didInitialScroll.current || opening !== 'ready') return;
    didInitialScroll.current = true;
    const el = scrollRef.current;
    const separator = el?.querySelector('.unread-sep');
    if (!el || !separator || pendingJump?.chatId === chatId) return;
    const offset = separator.getBoundingClientRect().top - el.getBoundingClientRect().top;
    el.scrollTop += offset - Math.min(64, el.clientHeight / 4);
  }, [opening, pendingJump, chatId]);

  useLayoutEffect(() => {
    const anchor = newerAnchor.current;
    if (!anchor || msgs?.loading) return;
    newerAnchor.current = null;
    const el = scrollRef.current;
    if (el?.contains(anchor.row)) {
      // Appending rows below a reversed feed moves the old page upward, even at scrollTop 0.
      el.scrollTop += anchor.row.getBoundingClientRect().top - el.getBoundingClientRect().bottom - anchor.offset;
    }
  }, [msgs?.loading, msgs?.items]);

  // A full page of imported parts may occupy just one card. Keep history reachable without a scrollbar.
  useEffect(() => {
    const el = scrollRef.current;
    if (!channelView || !chat.articleLimit || opening !== 'ready' || !el || msgs?.loading ||
        !el.querySelector('.article-row') || el.scrollHeight > el.clientHeight + 1) return;
    if (msgs?.hasNewer) void loadNewer(chatId).catch(() => {});
    else if (msgs?.hasMore) void loadMessages(chatId, true).catch(() => {});
  }, [channelView, chat.articleLimit, opening, chatId, msgs?.items, msgs?.hasMore, msgs?.hasNewer]);

  const readAtEnd = useCallback(() => {
    const el = scrollRef.current;
    if (inThread || opening !== 'ready' || !el || el.scrollTop < -2 || pendingJump?.chatId === chatId) return;
    if (Date.now() < jumpingUntil.current || document.visibilityState !== 'visible') return;
    if (!useStore.getState().messages[chatId]?.hasNewer) markRead(chatId);
  }, [chatId, inThread, opening, pendingJump]);

  useEffect(() => {
    readAtEnd();
  }, [msgs?.items, msgs?.hasNewer, readAtEnd]);

  useEffect(() => {
    document.addEventListener('visibilitychange', readAtEnd);
    window.addEventListener('focus', readAtEnd);
    return () => {
      document.removeEventListener('visibilitychange', readAtEnd);
      window.removeEventListener('focus', readAtEnd);
    };
  }, [readAtEnd]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el || opening !== 'ready') return;
    const anchor = newerAnchor.current;
    if (anchor?.row.isConnected) anchor.offset = anchor.row.getBoundingClientRect().top - el.getBoundingClientRect().bottom;
    setShowDown(el.scrollTop < -300);
    if (goLatest || Date.now() < jumpingUntil.current) return;
    const fromTop = el.scrollHeight - el.clientHeight + el.scrollTop;
    // the column is reversed: scrollTop 0 is the bottom
    const feed = useStore.getState().messages[feedKey(chatId, threadId)];
    if (feed && !feed.loading) {
      if (el.scrollTop > -400 && feed.hasNewer) {
        const lastId = [...feed.items].reverse().find((m) => m.id > 0)?.id;
        const row = lastId && el.querySelector(`#msg-${lastId}`)?.closest('.msg-row');
        if (row) newerAnchor.current = { row, offset: row.getBoundingClientRect().top - el.getBoundingClientRect().bottom };
        void loadNewer(chatId, threadId).catch(() => {});
      } else if (fromTop < 400 && feed.hasMore) {
        void loadMessages(chatId, true, threadId).catch(() => {});
      }
    }
    readAtEnd();
  };

  const scrollToBottom = () => setGoLatest(true);

  useEffect(() => {
    if (!goLatest || opening !== 'ready' || msgs?.loading) return;
    if (msgs?.hasNewer) {
      void loadMessages(chatId, false, threadId).catch((error) => {
        setGoLatest(false);
        toastError(error);
      });
      return;
    }
    jumpingUntil.current = 0;
    scrollRef.current?.scrollTo({ top: 0 });
    setShowDown(false);
    setGoLatest(false);
    readAtEnd();
  }, [goLatest, opening, msgs?.loading, msgs?.hasNewer, chatId, threadId, readAtEnd]);

  const flash = (el: HTMLElement) => {
    jumpingUntil.current = Date.now() + 1200;
    const behavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
    el.scrollIntoView({ block: 'center', behavior });
    el.classList.add('flash');
    setTimeout(() => el.classList.remove('flash'), 1500);
  };

  /** Scroll to a message, loading the part of the history around it if needed. */
  const jumpTo = useCallback(
    async (id: number) => {
      const selector = `#${CSS.escape(`msg-${id}`)}`;
      const el = scrollRef.current?.querySelector<HTMLElement>(selector);
      if (el) return flash(el.closest<HTMLElement>('.msg-row') ?? el);
      if (opening !== 'ready' || useStore.getState().messages[feedKey(chatId, threadId)]?.loading) {
        setPendingJump({ chatId, messageId: id });
        return;
      }
      jumpingUntil.current = Date.now() + 2000;
      try {
        await loadAround(chatId, { id }, threadId);
      } catch (e) {
        return toastError(e);
      }
      await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 30)));
      const loaded = scrollRef.current?.querySelector<HTMLElement>(selector);
      if (loaded) flash(loaded.closest<HTMLElement>('.msg-row') ?? loaded);
      else if (scrollRef.current) toast(t.chat.messageNotFound);
    },
    [chatId, threadId, opening],
  );

  /** Calendar: first message of the day. */
  const jumpToDate = async (ts: number) => {
    try {
      await loadAround(chatId, { date: ts });
    } catch (e) {
      return toastError(e);
    }
    const first = useStore.getState().messages[chatId]?.items.find((m) => m.createdAt >= ts && m.id > 0);
    if (first) void jumpTo(first.id);
  };

  // a tap on a date pill opens a calendar to jump to another day (the main feed only)
  const dateRef = useRef<HTMLInputElement>(null);
  const openCalendar = useCallback((ts: number) => {
    const el = dateRef.current;
    if (!el) return;
    const d = new Date(ts);
    // the calendar opens on the month of the tapped day
    el.value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    try {
      el.showPicker();
    } catch {
      el.click();
    }
  }, []);

  // opened from the global message search
  useEffect(() => {
    if (!pendingJump || pendingJump.chatId !== chatId || opening !== 'ready' || msgs?.loading) return;
    setPendingJump(null);
    void jumpTo(pendingJump.messageId);
  }, [pendingJump, chatId, opening, msgs?.loading, jumpTo]);

  function startEdit(m: MessageDTO) {
    setReply(null);
    setEditing(m);
  }

  const toggleSelect = useCallback((m: MessageDTO) => {
    if (m.id < 0 || m.kind === 'service') return;
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(m.id)) n.delete(m.id);
      else n.add(m.id);
      return n;
    });
  }, []);

  const onMenu = useCallback((x: number, y: number, msg: MessageDTO) => {
    if (msg.id < 0) return;
    setMenu({ x, y, msg });
  }, []);

  const onOpenMedia = useCallback(
    (files: FileDTO[], index: number, msg: MessageDTO) =>
      setViewer({
        files,
        index,
        meta: files.map(() => ({
          senderId: msg.senderId,
          senderName: msg.signature ?? msg.sender?.firstName,
          at: msg.createdAt,
          chatId: msg.chatId,
          messageId: msg.id,
        })),
      }),
    [],
  );
  const onSwipeReply = useCallback(
    (m: MessageDTO) => {
      if (m.id > 0 && canWrite) {
        setEditing(null);
        setReply(m);
      }
    },
    [canWrite],
  );
  const onOpenComments = useCallback((m: MessageDTO) => navigate(`/c/${chatId}/t/${m.id}`), [chatId, navigate]);
  const onUserClick = useCallback((userId: number) => ui.openInfo({ kind: 'user', userId }), []);
  const canReact = (chat.type === 'private' || chat.reactionsEnabled) && (chat.me.isMember || superGroup);
  const onReact = useCallback((m: MessageDTO, emoji: string) => void react(m, emoji), []);
  const onShowReactors = useCallback((m: MessageDTO) => setReactorsMsg(m), []);

  const canDeleteForAll = (m: MessageDTO) =>
    m.senderId === me.id || chat.type === 'private' || chat.me.rights.deleteMessages;

  function menuItems(m: MessageDTO): MenuItem[] {
    const out: MenuItem[] = [];
    if (chat.type === 'private' && chat.peer?.id === me.id && m.id > 0) out.push({ label: t.enhance.tags, icon: <Pencil size={18} />, onClick: () => setSavedMeta(m) });
    if (m.kind === 'service') {
      out.push({ label: t.chat.delete, icon: <Trash2 size={18} />, danger: true, onClick: () => setDeleteIds([m.id]) });
      return out;
    }
    // "who read": own messages in small groups, for a week, once somebody has read them
    if (
      isGroup &&
      m.senderId === me.id &&
      chat.memberCount <= READERS_MAX_MEMBERS &&
      Date.now() - m.createdAt < READERS_DAYS * 86400_000 &&
      chat.othersReadId >= m.id
    ) {
      out.push({ label: t.readers.menu, icon: <Eye size={18} />, onClick: () => setReadersMsg(m) });
    }
    if (canWrite) out.push({ label: t.chat.reply, icon: <Reply size={18} />, onClick: () => { setEditing(null); setReply(m); } });
    // in a group: answer the author in a private chat, with the message quoted in the field
    if (isGroup && !inThread && m.sender && m.senderId !== me.id && !m.sender.isBot && !impersonating) {
      out.push({ label: t.chat.replyPrivately, icon: <MessageCircleReply size={18} />, onClick: () => void replyPrivately(m) });
    }
    const canEdit = inThread
      ? m.senderId === me.id
      : m.senderId === me.id
        ? chat.me.canSend
        : isChannel && chat.me.rights.editMessages;
    const isCard = m.kind === 'transfer' || m.kind === 'fund' || m.kind === 'checklist' || m.kind === 'gift';
    if (canEdit && !m.forwardedFrom && !m.poll && !isCard && m.kind !== 'sticker')
      out.push({ label: t.chat.edit, icon: <Pencil size={18} />, onClick: () => startEdit(m) });
    if (m.poll && !m.poll.closed) {
      if (pollVoted(m.poll) && (m.poll.allowVoteChanges ?? !m.poll.quiz))
        out.push({ label: t.chat.retractVote, icon: <Undo2 size={18} />, onClick: () => void retractVote(m) });
      const canStop =
        m.senderId === me.id || chat.me.rights.deleteMessages || (isChannel && chat.me.rights.editMessages);
      if (canStop)
        out.push({
          label: m.poll.quiz ? t.chat.stopQuiz : t.chat.stopPoll,
          icon: <CircleStop size={18} />,
          onClick: () => setStopPollMsg(m),
        });
    }
    if (m.text)
      out.push({
        label: t.chat.copyText,
        icon: <Copy size={18} />,
        onClick: async () => toast((await copyText(m.text)) ? t.chat.textCopied : t.common.copyFailed),
      });
    if ((isGroup || isChannel) && !inThread && m.id > 0) {
      out.push({
        label: t.chat.copyLink,
        icon: <Link2 size={18} />,
        onClick: async () => toast((await copyText(messageLink(chat, m.id))) ? t.chat.linkCopied : t.common.copyFailed),
      });
    }
    if (chat.me.canPin && !inThread) {
      const pinned = chat.pinned.some((p) => p.id === m.id);
      out.push({
        label: pinned ? t.chat.unpin : t.chat.pin,
        icon: pinned ? <PinOff size={18} /> : <Pin size={18} />,
        onClick: () => post(`/api/chats/${chatId}/pins`, { messageId: m.id, pinned: !pinned }).catch(toastError),
      });
    }
    if (m.id > 0) out.push({ label: t.chat.remind, icon: <AlarmClock size={18} />, onClick: () => setRemindMsg(m) });
    if (!isCard) out.push({ label: t.chat.forward, icon: <Forward size={18} />, onClick: () => setForwardIds([m.id]) });
    if (!isCard && m.id > 0 && !impersonating && !(chat.type === 'private' && chat.peer?.id === me.id))
      out.push({ label: t.chat.saveToFavorites, icon: <Bookmark size={18} />, onClick: () => void saveToFavorites(m) });
    out.push({ label: t.chat.select, icon: <CheckSquare size={18} />, onClick: () => toggleSelect(m) });
    out.push({ label: t.chat.delete, icon: <Trash2 size={18} />, danger: true, onClick: () => setDeleteIds([m.id]) });
    return out;
  }

  /** The text of the selected messages, oldest first; several of them get their author and time like in Telegram. */
  async function copySelected() {
    const picked = items.filter((m) => selected.has(m.id) && m.text.trim() && m.kind !== 'sticker');
    if (!picked.length) return toast(t.chat.nothingToCopy);
    const author = (m: MessageDTO) => (channelView ? chat.title : m.signature ?? (m.sender ? fullName(m.sender) : t.common.someone));
    const body =
      picked.length === 1 ? picked[0]!.text : picked.map((m) => `${author(m)}, [${timeHM(m.createdAt)}]\n${m.text}`).join('\n\n');
    if (await copyText(body)) {
      toast(t.chat.selectedCopied(picked.length));
      setSelected(new Set());
    } else toast(t.common.copyFailed);
  }

  // Esc leaves the selection (a window open over the chat closes first)
  useEffect(() => {
    if (!selectionMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('.modal-backdrop, .ctx-menu')) setSelected(new Set());
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectionMode]);

  /** One tap: a copy of the message goes to «Избранное», the chat stays open. */
  async function saveToFavorites(m: MessageDTO) {
    try {
      const c = await post<ChatDTO>('/api/chats/private', { userId: me.id });
      upsertChat(c);
      const list = await post<MessageDTO[]>('/api/messages/forward', { ids: [m.id], fromChatId: chatId, toChatId: c.id });
      list.forEach((x) => addMessage(x, { fromSelf: true }));
      toast(t.forward.savedOne);
    } catch (e) {
      toastError(e);
    }
  }

  async function replyPrivately(m: MessageDTO) {
    try {
      const c = await post<ChatDTO>('/api/chats/private', { userId: m.senderId });
      upsertChat(c);
      const quote = messagePreview(m).slice(0, 300);
      const key = draftKey(c.id);
      const draft = useStore.getState().drafts[key] ?? '';
      // the quote comes first and leaves an empty line to write under it
      setDraft(key, `${quote ? `> ${quote}\n` : ''}${draft}`);
      navigate(`/c/${c.id}`);
    } catch (e) {
      toastError(e);
    }
  }

  async function doDelete(ids: number[], forAll: boolean) {
    try {
      await post('/api/messages/delete', { ids, forAll });
      removeMessages(chatId, ids);
      setSelected(new Set());
    } catch (e) {
      toastError(e);
    }
  }

  // a swipe to the right leaves the chat on a phone (a thread goes back to its channel)
  const viewRef = useRef<HTMLDivElement>(null);
  useSwipeBack(viewRef, () => {
    if (searchOpen) setSearchOpen(false);
    else navigate(inThread ? `/c/${chat.id}` : '/');
  }, !selectionMode, !inThread && !searchOpen, searchOpen ? 'search' : 'chat');

  // drag & drop
  const dropHandlers = (inThread ? canWrite : chat.me.canSendMedia)
    ? {
        onDragEnter: (e: React.DragEvent) => {
          if (!e.dataTransfer.types.includes('Files')) return;
          dragDepth.current++;
          setDragOver(true);
        },
        onDragLeave: () => {
          dragDepth.current = Math.max(0, dragDepth.current - 1);
          if (!dragDepth.current) setDragOver(false);
        },
        onDragOver: (e: React.DragEvent) => e.preventDefault(),
        onDrop: (e: React.DragEvent) => {
          e.preventDefault();
          dragDepth.current = 0;
          setDragOver(false);
          const files = [...e.dataTransfer.files];
          if (files.length) composerRef.current?.addFiles(files);
        },
      }
    : {};

  // subtitle
  const typers = Object.entries(typing ?? {})
    .filter(([id, until]) => until > Date.now() && Number(id) !== me.id)
    .map(([id]) => users[Number(id)]);
  // one verb only when everybody does the same thing
  const acts = new Set(
    Object.entries(typing ?? {})
      .filter(([id, until]) => until > Date.now() && Number(id) !== me.id)
      .map(([id]) => typingAction?.[Number(id)] ?? ''),
  );
  const sharedAction = acts.size === 1 ? ([...acts][0] || undefined) as 'voice' | 'round' | undefined : undefined;
  let subtitle: React.ReactNode = '';
  if (typers.length) {
    subtitle = (
      <span className="accent">
        {isGroup
          ? t.chat.groupTyping(
              typers
                .slice(0, 2)
                .map((u) => u?.firstName || u?.username || t.common.someone)
                .join(', '),
              typers.length > 1,
              sharedAction,
            )
          : t.chat.typingAction(sharedAction)}
      </span>
    );
  } else if (isChannel) {
    subtitle = chatMembersLabel(chat);
  } else if (isGroup) {
    subtitle = `${chatMembersLabel(chat)}${chat.onlineCount > 1 ? t.chat.online(chat.onlineCount) : ''}`;
  } else if (peer && !saved) {
    subtitle = <span className={peer.online ? 'accent' : ''}>{lastSeen(peer)}</span>;
  }

  // a bot asked for an answer to its message (ForceReply): the reply to it is already prepared
  useEffect(() => {
    if (!forceMsgId || forcedFor.current === forceMsgId) return;
    const m = items.find((x) => x.id === forceMsgId);
    if (m) {
      forcedFor.current = forceMsgId;
      setReply(m);
    }
  }, [forceMsgId, items]);

  async function startBot() {
    try {
      const m = await post<MessageDTO>(`/api/chats/${chatId}/messages`, { text: startPayload ? `/start ${startPayload}` : '/start' });
      addMessage(m, { fromSelf: true });
      useStore.setState({ botStart: null });
      void scrollToBottom();
    } catch (e) {
      toastError(e);
    }
  }

  const pins = inThread ? [] : chat.pinned;
  const pin = pins[Math.min(pinIndex, pins.length - 1)];

  const rendered = useMemo(() => {
    const days: { key: string; rows: React.ReactNode[] }[] = [];
    if (!showHistory) return [];
    const limit = channelView && !selectionMode ? chat.articleLimit ?? 300 : 0;
    const groups = new Map<number, number[]>();
    const displayed = !limit ? items : items.filter(m => {
      if (!m.article || m.article.parts < 2) return true;
      const ids = groups.get(m.article.item);
      if (ids) { ids.push(m.id); return false; }
      groups.set(m.article.item, []);
      return true;
    });
    displayed.forEach((m, i) => {
      const aliases = m.article ? groups.get(m.article.item) : undefined;
      const prev = displayed[i - 1];
      const next = displayed[i + 1];
      const newDay = !prev || !isSameDay(prev.createdAt, m.createdAt);
      // channel posts are separate bubbles, never grouped
      const groupBreak = (a: MessageDTO | undefined, b: MessageDTO | undefined) =>
        channelView || !a || !b || b.id === unreadMessageId || a.senderId !== b.senderId || a.kind === 'service' || b.kind === 'service' || a.kind === 'gift' || b.kind === 'gift' || !isSameDay(a.createdAt, b.createdAt) || Math.abs(b.createdAt - a.createdAt) > 5 * 60_000;
      if (newDay) {
        days.push({
          key: new Date(m.createdAt).toDateString(),
          rows: [
            <div key="date" className="day-sep">
              {inThread ? <span>{dayLabel(m.createdAt)}</span> : (
                <button type="button" title={t.search.toDate} onClick={() => openCalendar(m.createdAt)}>
                  {dayLabel(m.createdAt)}
                </button>
              )}
            </div>,
          ],
        });
      }
      const out = days.at(-1)!.rows;
      if (m.id === unreadMessageId || (unreadMessageId != null && aliases?.includes(unreadMessageId))) {
        out.push(
          <div key="unread" className="unread-sep">
            {t.chat.unreadMessages}
          </div>,
        );
      }
      // channel posts are shown the same way to everybody, admins included
      const mine = !channelView && m.senderId === me.id;
      out.push(
        <MessageBubble
          key={m.clientId && m.id < 0 ? m.clientId : m.id}
          msg={m}
          isGroup={groupView}
          articleLimit={limit}
          aliases={aliases}
          isChannel={channelView}
          mine={mine}
          read={mine && (inThread || chat.othersReadId >= m.id)}
          onOpenComments={channelView ? onOpenComments : undefined}
          first={groupBreak(prev, m) || newDay}
          last={groupBreak(m, next)}
          selected={selected.has(m.id)}
          selectionMode={selectionMode}
          onMenu={onMenu}
          onToggleSelect={toggleSelect}
          onReplyClick={jumpTo}
          onOpenMedia={onOpenMedia}
          onSwipeReply={onSwipeReply}
          onUserClick={onUserClick}
          canReact={canReact}
          onReact={onReact}
          onShowReactors={onShowReactors}
          highlight={highlight}
        />,
      );
    });
    return days.map(({ key, rows }) => <div className="message-day" key={key}>{rows}</div>);
  }, [showHistory, unreadMessageId, chat.articleLimit, items, selected, selectionMode, chat.othersReadId, groupView, channelView, onOpenComments, me.id, canReact, onReact, onShowReactors, highlight, onMenu, toggleSelect, jumpTo, onOpenMedia, onSwipeReply, onUserClick, inThread, openCalendar]);

  return (
    <div className="chat-view" ref={viewRef} {...dropHandlers}>
      {selectionMode ? (
        <header className="chat-head selection">
          <button className="icon-btn" onClick={() => setSelected(new Set())}>
            <X size={22} />
          </button>
          <div className="chat-head-title">{t.chat.selected(selected.size)}</div>
          <button className="icon-btn" onClick={() => void copySelected()} aria-label={t.chat.copySelected} title={t.chat.copySelected}>
            <Copy size={21} />
          </button>
          <button className="icon-btn" onClick={() => setForwardIds([...selected])} aria-label={t.chat.forward}>
            <Forward size={22} />
          </button>
          <button className="icon-btn danger" onClick={() => setDeleteIds([...selected])} aria-label={t.chat.delete}>
            <Trash2 size={22} />
          </button>
        </header>
      ) : searchOpen ? (
        <ChatSearch
          key={searchSeed.n}
          chatId={chatId}
          initialQuery={searchSeed.q}
          byAuthor={chat.type === 'group' && chat.me.canSeeMembers}
          onClose={() => {
            setSearchOpen(false);
            setSearchSeed((s) => ({ q: '', n: s.n + 1 }));
            setHighlight('');
          }}
          onJump={(m) => { if (m.threadId) { setPendingJump({ chatId, messageId: m.id }); navigate(`/c/${chatId}/t/${m.threadId}`); } else void jumpTo(m.id); }}
          onQuery={setHighlight}
          onDate={(ts) => void jumpToDate(ts)}
        />
      ) : inThread ? (
        <header className="chat-head">
          <button className="icon-btn" onClick={() => navigate(`/c/${chatId}`)} aria-label={t.common.back}>
            <ArrowLeft size={22} />
          </button>
          <div className="chat-head-main">
            <div className="chat-head-text">
              <div className="chat-head-title">{t.comments.title(threadPost?.commentCount ?? items.filter((m) => m.id > 0).length)}</div>
              <div className="chat-head-sub">{chat.title}</div>
            </div>
          </div>
        </header>
      ) : (
        <header className="chat-head">
          <button className="icon-btn back-btn" onClick={() => navigate('/')} aria-label={t.common.back}>
            <ArrowLeft size={22} />
          </button>
          <button type="button" className="chat-head-main" onClick={() => ui.openInfo({ kind: 'chat' })}>
            <Avatar
              id={peer && !isGroup ? peer.id : chat.id}
              name={chat.title}
              fileId={chat.type !== 'private' ? chat.avatarFileId : peer?.avatarFileId}
              size={42}
              saved={saved}
            />
            <div className="chat-head-text">
              <div className="chat-head-title">
                {!saved && chat.type === 'private' ? <UserName user={peer} name={chat.title} botTag={false} /> : chat.title}
              </div>
              <div className="chat-head-sub">{subtitle}</div>
            </div>
          </button>
          {chat.type === 'private' && peer && !saved && !peer.isBot && !impersonating && (
            <GiftChatButton owner={{ type: 'user', id: peer.id }} />
          )}
          <button className="icon-btn" onClick={() => setSearchOpen(true)} aria-label={t.search.inChat}>
            <Search size={21} />
          </button>
          {canCall ? (
            <>
              <button className="icon-btn head-video" onClick={() => call(true)} aria-label={t.call.video} title={t.call.video}>
                <Video size={22} />
              </button>
              <button className="icon-btn" onClick={() => call(false)} aria-label={t.call.call} title={t.call.call}>
                <Phone size={21} />
              </button>
            </>
          ) : (
            <button className="icon-btn" onClick={() => ui.openInfo({ kind: 'chat' })} aria-label={t.chat.info}>
              <Info size={22} />
            </button>
          )}
        </header>
      )}

      {savedMeta && <SavedMetaModal message={savedMeta} onClose={() => setSavedMeta(null)} />}
      {!inThread && chat.type === 'private' && chat.peer?.id === me.id && <SavedBar chatId={chatId} onJump={id => void jumpTo(id)} />}
      {isGroup && !inThread && !impersonating && <GroupCallBanner chatId={chatId} />}

      {!inThread && chat.pendingRequests > 0 && (
        <button className="requests-bar" onClick={() => setRequestsOpen(true)}>
          <UserPlus size={18} />
          <span>{t.invites.requestsBar(chat.pendingRequests)}</span>
        </button>
      )}

      {pin && (
        <div className="pinned-bar" onClick={() => { void jumpTo(pin.id); setPinIndex((i) => (i + 1) % pins.length); }}>
          <div className="pinned-lines">
            {pins.slice(0, 4).map((p, i) => (
              <i key={p.id} className={i === Math.min(pinIndex, pins.length - 1) % 4 ? 'on' : ''} />
            ))}
          </div>
          <div className="pinned-body">
            <b>{t.chat.pinnedMessage}{pins.length > 1 ? ` #${pins.length - Math.min(pinIndex, pins.length - 1)}` : ''}</b>
            <span>{messagePreview(pin)}</span>
          </div>
          {chat.me.canPin && (
            <button
              className="icon-btn"
              onClick={(e) => {
                e.stopPropagation();
                post(`/api/chats/${chatId}/pins`, { messageId: pin.id, pinned: false }).catch(toastError);
              }}
              aria-label={t.chat.unpin}
            >
              <X size={18} />
            </button>
          )}
        </div>
      )}

      <div className="message-pane">
        {opening === 'error' && (
          <div className="chat-load-error">
            <span className="empty-pill" role="status">{t.chat.historyLoadFailed}</span>
            <button className="btn text" onClick={() => setOpening('pending')}>{t.chat.retryHistory}</button>
          </div>
        )}
        <div className="messages scroll" ref={scrollRef} onScroll={onScroll}>
          {(opening === 'pending' || opening === 'loading') && <div className="empty-chat"><Spinner /></div>}
          {showHistory && (
            <div className="messages-inner">
              {msgs?.loading && msgs.hasMore && (
                <div className="list-loader">
                  <Spinner size={24} />
                </div>
              )}
              {inThread && threadPost && msgs?.loaded && !msgs.hasMore && (
                <>
                  <MessageBubble
                    msg={threadPost}
                    isGroup={false}
                    isChannel
                    articleLimit={chat.articleLimit}
                    mine={false}
                    read={false}
                    first
                    last
                    selected={false}
                    selectionMode={selectionMode}
                    onMenu={() => {}}
                    onToggleSelect={() => {}}
                    onReplyClick={() => {}}
                    onOpenMedia={onOpenMedia}
                    onSwipeReply={() => {}}
                    onUserClick={onUserClick}
                    canReact={canReact}
                    onReact={onReact}
                    onShowReactors={onShowReactors}
                    onCoinReactionChange={updateThreadCoinReactions}
                  />
                  <div className="unread-sep thread-start">{t.comments.start}</div>
                </>
              )}
              {msgs?.loaded && !items.length && !inThread && (
                <div className="empty-chat">
                  {botPeer ? <BotIntro bot={botPeer} /> : <div className="empty-pill">{saved ? t.chat.savedEmpty : isChannel ? t.chat.channelEmpty : t.chat.empty}</div>}
                </div>
              )}
              {rendered}
            </div>
          )}
        </div>

        {opening === 'ready' && (
          <div className="float-btns">
            {chat.unreadMentions.length > 0 && !inThread && (
              <button
                className="down-btn"
                aria-label={t.chat.nextMention}
                title={t.chat.nextMention}
                onClick={() => {
                  const id = chat.unreadMentions[0]!;
                  consumeMention(chatId, id);
                  void jumpTo(id);
                }}
              >
                <AtSign size={22} />
                <span className="badge">{chat.unreadMentions.length}</span>
              </button>
            )}
            {(showDown || msgs?.hasNewer) && (
              <button className="down-btn" onClick={scrollToBottom} disabled={goLatest} aria-label={t.chat.scrollDown} title={t.chat.scrollDown}>
                {goLatest ? <Spinner size={20} /> : <ArrowDown size={22} />}
                {!inThread && chat.unreadCount > 0 && <span className="badge">{chat.unreadCount}</span>}
              </button>
            )}
          </div>
        )}
      </div>

      <footer className="chat-foot">
        {inThread ? (
          canWrite ? (
            <Composer
              ref={composerRef}
              chat={chat}
              reply={reply}
              editing={editing}
              threadId={threadId}
              onRestoreReply={setReply}
            onCancelReply={() => setReply(null)}
              onCancelEdit={() => setEditing(null)}
              onSent={scrollToBottom}
            />
          ) : !chat.me.isMember && chat.isPublic && !chat.me.isBanned ? (
            <JoinButton chat={chat} label={t.chat.joinChannel} />
          ) : (
            <div className="foot-note">{chat.commentsEnabled ? t.comments.subscribe : t.comments.closed}</div>
          )
        ) : chat.peerBlocked && chat.peer ? (
          <button className="join-btn danger-text" onClick={() => void setBlocked(chat.peer!.id, false)}>
            {t.privacy.unblock}
          </button>
        ) : needsStart && chat.me.canSend ? (
          <button className="join-btn bot-start" onClick={() => void startBot()}>
            {t.bots.start}
          </button>
        ) : chat.me.canSend ? (
          <Composer
            ref={composerRef}
            chat={chat}
            reply={reply}
            editing={editing}
            onRestoreReply={setReply}
            onCancelReply={() => setReply(null)}
            onCancelEdit={() => setEditing(null)}
            onSent={scrollToBottom}
          />
        ) : !chat.me.isMember && (isGroup || isChannel) ? (
          chat.isPublic && !chat.me.isBanned ? (
            <JoinButton chat={chat} label={isChannel ? t.chat.joinChannel : t.chat.joinGroup} />
          ) : (
            <div className="foot-note">{isChannel ? t.chat.notSubscriber : t.chat.notMember}</div>
          )
        ) : isChannel ? (
          <div className="channel-footer-actions">
            <ChannelGiftAttachment chat={chat} />
            <button
              className="join-btn"
              onClick={(e) => {
                if (chat.me.notificationsMuted) return void setNotifications(chatId, false);
                const r = e.currentTarget.getBoundingClientRect();
                setMuteAt({ x: r.left + r.width / 2 - 100, y: r.top });
              }}
            >
              {chat.me.notificationsMuted ? <Bell size={18} /> : <BellOff size={18} />}
              {chat.me.notificationsMuted ? t.chat.unmute : t.chat.mute}
            </button>
          </div>
        ) : chat.me.mutedUntil ? (
          <div className="foot-note">
            {t.chat.muted}
            {chat.me.mutedUntil < 253402300799000 ? ` ${t.common.until(new Date(chat.me.mutedUntil).toLocaleString(t.locale, { dateStyle: 'short', timeStyle: 'short' }))}` : ''}
          </div>
        ) : (
          <div className="foot-note">{t.chat.restricted}</div>
        )}
      </footer>

      {!inThread && (
        <input
          ref={dateRef}
          type="date"
          className="hidden-date"
          max={new Date().toISOString().slice(0, 10)}
          onChange={(e) => {
            if (!e.target.value) return;
            const [y, mo, d] = e.target.value.split('-').map(Number);
            void jumpToDate(new Date(y!, mo! - 1, d!).getTime());
          }}
          tabIndex={-1}
          aria-hidden
        />
      )}
      {requestsOpen && <RequestsModal chat={chat} onClose={() => setRequestsOpen(false)} />}
      {remindMsg && (
        <ScheduleModal
          title={t.chat.remind}
          confirmLabel={t.chat.remindConfirm}
          onClose={() => setRemindMsg(null)}
          onPick={(at) =>
            post(`/api/messages/${remindMsg.id}/remind`, { at })
              .then(() => toast(t.chat.remindDone))
              .catch(toastError)
          }
        />
      )}
      {dragOver && (
        <div className="drop-zone">
          <Upload size={42} />
          <span>{t.chat.dropFiles}</span>
        </div>
      )}

      {muteAt && <MuteMenu chatId={chatId} x={muteAt.x} y={muteAt.y} onClose={() => setMuteAt(null)} />}
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          items={menuItems(menu.msg)}
          onClose={() => setMenu(null)}
          header={
            canReact && menu.msg.kind !== 'service' ? (
              <QuickReactions
                current={menu.msg.reactions.find((r) => r.mine)?.emoji}
                onPick={(emoji) => {
                  setMenu(null);
                  void react(menu.msg, emoji);
                }}
              />
            ) : undefined
          }
        />
      )}
      {forwardIds && (
        <ForwardDialog
          fromChatId={chatId}
          ids={forwardIds}
          onClose={() => setForwardIds(null)}
          onDone={() => setSelected(new Set())}
        />
      )}
      {deleteIds && (
        <DeleteDialog
          chat={chat}
          peerName={peer ? fullName(peer) : ''}
          msgs={items.filter((m) => deleteIds.includes(m.id))}
          canForAll={(m) => canDeleteForAll(m)}
          onClose={() => setDeleteIds(null)}
          onDelete={(forAll) => doDelete(deleteIds, forAll)}
        />
      )}
      {viewer && <MediaViewer files={viewer.files} index={viewer.index} meta={viewer.meta} onClose={() => setViewer(null)} />}
      {readersMsg && <ReadersModal msg={readersMsg} onClose={() => setReadersMsg(null)} />}
      {reactorsMsg && <ReactorsModal msg={reactorsMsg} onClose={() => setReactorsMsg(null)} />}
      {stopPollMsg && (
        <Confirm
          title={t.chat.stopPollTitle}
          text={t.chat.stopPollText}
          confirmLabel={t.chat.stopPollConfirm}
          danger
          onClose={() => setStopPollMsg(null)}
          onConfirm={() => void stopPoll(stopPollMsg)}
        />
      )}
    </div>
  );
}

function DeleteDialog({
  chat,
  peerName,
  msgs,
  canForAll,
  onClose,
  onDelete,
}: {
  chat: ChatDTO;
  peerName: string;
  msgs: MessageDTO[];
  canForAll: (m: MessageDTO) => boolean;
  onClose: () => void;
  onDelete: (forAll: boolean) => void;
}) {
  const allForAll = msgs.length > 0 && msgs.every(canForAll);
  const saved = chat.type === 'private' && chat.peer?.id === useStore.getState().me?.id;
  const isGroup = chat.type !== 'private';
  const [forAll, setForAll] = useState(true);
  const n = msgs.length;
  return (
    <Modal
      title={n > 1 ? t.chat.deleteMany(n) : t.chat.deleteOne}
      onClose={onClose}
      className="confirm-modal"
      footer={
        <>
          <button
            className="btn primary danger-fill"
            onClick={() => {
              onClose();
              onDelete(allForAll && (saved || isGroup || forAll));
            }}
          >
            {t.common.delete}
          </button>
          <button className="btn" onClick={onClose}>
            {t.common.cancel}
          </button>
        </>
      }
    >
      {allForAll && !saved && !isGroup && (
        <label className="check-row">
          <input type="checkbox" checked={forAll} onChange={(e) => setForAll(e.target.checked)} />
          <span>{t.chat.deleteAlsoFor(peerName || t.chat.peerFallback)}</span>
        </label>
      )}
      {isGroup && allForAll && <p className="muted-text">{t.chat.deleteForAllGroup}</p>}
      {!allForAll && <p className="muted-text">{t.chat.deleteOnlyForMe}</p>}
    </Modal>
  );
}

/** A link to one message: public chats by their name, others by id (works for their members). */
export const messageLink = (chat: ChatDTO, messageId: number) =>
  chat.isPublic && chat.publicUsername
    ? `${location.origin}/u/${chat.publicUsername}/${messageId}`
    : `${location.origin}/c/${chat.id}/m/${messageId}`;

/** "Вступить" of a public chat; with approval on it sends a request, then offers to take it back. */
function JoinButton({ chat, label }: { chat: ChatDTO; label: string }) {
  const refresh = () => fetchChat(chat.id).catch(() => null);
  if (chat.joinRequested) {
    return (
      <button
        className="join-btn"
        onClick={async () => {
          try {
            await del(`/api/chats/${chat.id}/request`);
            await refresh();
          } catch (e) {
            toastError(e);
          }
        }}
      >
        {t.invites.requestPending} · {t.invites.cancelRequest}
      </button>
    );
  }
  return (
    <button
      className="join-btn"
      onClick={async () => {
        try {
          const r = await post<JoinResult>(`/api/chats/${chat.id}/join`);
          if ('requested' in r) {
            toast(t.invites.requestSent);
            await refresh();
          } else upsertChat(r);
        } catch (e) {
          toastError(e);
        }
      }}
    >
      {chat.joinApproval ? t.invites.sendRequest : label}
    </button>
  );
}
