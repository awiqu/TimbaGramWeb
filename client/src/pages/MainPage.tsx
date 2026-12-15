import { GiftsHost } from '../components/gifts/Gifts';
import type { ChatDTO, InvitePreview, JoinResult, UserDTO } from '@timba/shared';
import { APP_NAME, hasAdminPermission } from '@timba/shared';
import { Bell, LogOut, Megaphone, MessageCircle, RefreshCw, ShieldCheck, WifiOff, X } from 'lucide-react';
import { Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { matchPath, useLocation, useNavigate } from 'react-router-dom';
import CallScreen from '../components/CallScreen';
import GroupCallScreen, { JoinCallModal } from '../components/GroupCallScreen';
import ChatView from '../components/ChatView';
import InfoPanel from '../components/InfoPanel';
import Sidebar from '../components/Sidebar';
import TicketChat from '../components/TicketChat';
import { BotAlertHost, PayInvoiceHost } from '../components/BotKeyboard';
import { LinkConfirmHost } from '../components/LinkConfirm';
import { StickerPackHost, openStickerPack } from '../components/Stickers';
import { IncomingPopup } from '../components/IncomingPopup';
import { NotificationCenter, NotificationPopup } from '../components/NotificationCenter';
import { BindEmailGate } from '../components/BindEmailGate';
import { openNotifications } from '../lib/notifications';
import { lazyNamed, prefetchWhenIdle } from '../lib/lazy';
import { openMatch, usePvp } from '../lib/pvp';
import { openSupportFolder, useSupportFolderBadge } from '../lib/support';
import { Avatar, Modal } from '../components/ui';
import { get, post } from '../lib/api';
import { LIST_VIEWS, useDesktop } from '../lib/desktop';
import { connectSocket, disconnectSocket, setNavigation, useSocketOffline } from '../lib/socket';
import { chatMembersLabel } from '../lib/format';
import {
  currentSubscription,
  enablePush,
  notificationPermission,
  onServiceWorkerNavigate,
  pushSupported,
  registerServiceWorker,
  secureUrl,
  syncPush,
} from '../lib/push';
import {
  loadAccounts,
  loadChats,
  loadFolders,
  returnToAdmin,
  setActiveChatGetter,
  setPendingJump,
  toast,
  toastError,
  ui,
  unreadTotal,
  upsertChat,
  useStore,
} from '../store';
import { t } from '../strings';

// the admin panel is for admins only, the invite popup appears when an invite comes: neither is in the first download
const loadAdminPanel = () => import('../components/AdminPanel');
const AdminPanel = lazyNamed(loadAdminPanel, 'default');
const PvpInvitePopup = lazyNamed(() => import('../components/Pvp'), 'PvpInvitePopup');

function PvpInviteHost() {
  const has = usePvp((s) => !!s.invite);
  return has ? (
    <Suspense fallback={null}>
      <PvpInvitePopup />
    </Suspense>
  ) : null;
}

/** The number on the icon of the installed app (where the system supports it). */
function setIconBadge(n: number) {
  const nav = navigator as Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
  try {
    if (n > 0) void nav.setAppBadge?.(n).catch(() => {});
    else void nav.clearAppBadge?.().catch(() => {});
  } catch {
    /* not supported */
  }
}

export default function MainPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const info = useStore((s) => s.info);
  const adminOpen = useStore((s) => s.adminOpen);
  // settings, games and the casino fill the window on a computer: no chat beside them
  const desktop = useDesktop();
  const shell = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const viewport = window.visualViewport;
    const el = shell.current;
    if (desktop || !viewport || !el) return;
    // Safari can pan the visual viewport without resizing the layout viewport.
    const sync = () => {
      if (viewport.scale !== 1) return;
      el.style.setProperty('--visible-height', `${viewport.height}px`);
      el.style.setProperty('--visible-top', `${viewport.offsetTop}px`);
    };
    sync();
    viewport.addEventListener('resize', sync);
    viewport.addEventListener('scroll', sync);
    return () => {
      viewport.removeEventListener('resize', sync);
      viewport.removeEventListener('scroll', sync);
      el.style.removeProperty('--visible-height');
      el.style.removeProperty('--visible-top');
    };
  }, [desktop]);
  const sidebarView = useStore((s) => s.sidebar);
  const wide = desktop && !LIST_VIEWS.includes(sidebarView);

  const threadMatch = matchPath('/c/:chatId/t/:postId', location.pathname);
  const chatMatch = matchPath('/c/:chatId', location.pathname) ?? threadMatch;
  const chatId = chatMatch ? Number(chatMatch.params.chatId) || null : null;
  const threadId = threadMatch ? Number(threadMatch.params.postId) || undefined : undefined;
  // support-privileged admins open a support ticket like a chat: /support/:ticketId (others have their tickets in the profile)
  const hasSupportPerm = useStore((s) => hasAdminPermission(s.me, 'support'));
  const ticketMatch = hasSupportPerm ? matchPath('/support/:ticketId', location.pathname) : null;
  const ticketId = ticketMatch ? Number(ticketMatch.params.ticketId) || null : null;
  const chatIdRef = useRef(chatId);
  chatIdRef.current = chatId;
  // useNavigate() returns a new function on every route change: the socket must not follow it
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;

  useEffect(() => {
    setNavigation(
      () => navigateRef.current('/', { replace: true }),
      () => chatIdRef.current,
    );
    setActiveChatGetter(() => chatIdRef.current);
    connectSocket();
    loadChats().catch(toastError);
    loadFolders().catch(() => {});
    void loadAccounts();
    // an admin opens the panel soon: it is fetched in the background while the browser is idle
    if (useStore.getState().me?.isAdmin) prefetchWhenIdle(loadAdminPanel);
    // the admin signed in as somebody else must not take over their push notifications
    if (!useStore.getState().me?.impersonator) void registerServiceWorker().then(() => syncPush());
    const offNav = onServiceWorkerNavigate((url) => navigateRef.current(url));
    return () => {
      offNav();
      disconnectSocket();
    };
  }, []);

  // unread badges of the other accounts on this browser: they have no socket of their own
  useEffect(() => {
    const refresh = () => document.visibilityState === 'visible' && useStore.getState().accounts.length > 1 && void loadAccounts();
    const timer = setInterval(refresh, 60_000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);

  // unread counter in the tab title, like "(3) TimbaGram"
  // the admin's tickets are among the chats: the tab title and the icon count them too
  const unread = useStore((s) => unreadTotal(s.chats)) + useSupportFolderBadge();
  const appName = useStore((s) => s.status?.appName ?? APP_NAME);
  useEffect(() => {
    document.title = unread ? `(${unread > 99 ? '99+' : unread}) ${appName}` : appName;
    // the app on the home screen shows the same number on its icon
    setIconBadge(unread);
  }, [unread, appName]);
  useEffect(
    () => () => {
      document.title = useStore.getState().status?.appName ?? APP_NAME;
      setIconBadge(0);
    },
    [],
  );

  useEffect(() => {
    ui.closeInfo();
  }, [chatId]);

  // a chat opened from a settings screen (a profile, a push) brings the list back on a computer
  useEffect(() => {
    if (chatId && window.matchMedia('(min-width: 768px)').matches && !LIST_VIEWS.includes(useStore.getState().sidebar)) ui.setSidebar('chats');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chatId, location.key]);

  // /support/:id from a push about a ticket; bare /support (the landing page link) opens the list. The admin gets the
  // ticket as a chat with the folder «Поддержка» beside it, a user gets their ticket in the profile
  useEffect(() => {
    const m = matchPath('/support/:id?', location.pathname);
    if (!m) return;
    const id = Number(m.params.id);
    if (hasSupportPerm) {
      if (id) {
        ui.setFolderTab('support');
        if (!LIST_VIEWS.includes(useStore.getState().sidebar)) ui.setSidebar('chats');
        return;
      }
      openSupportFolder();
    } else {
      useStore.setState({ supportTicketId: id || null });
      ui.setSidebar(id ? 'supportTicket' : 'support');
    }
    navigate('/', { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname, location.key, hasSupportPerm, navigate]);

  // /notifications/bank|support from a push of the bank or support
  useEffect(() => {
    const m = matchPath('/notifications/:kind', location.pathname);
    if (!m) return;
    openNotifications(m.params.kind === 'support' ? 'support' : 'bank');
    navigate('/', { replace: true });
  }, [location.pathname, navigate]);

  // /premium from a reminder of the weekly bonus or of the premium's end
  useEffect(() => {
    if (location.pathname !== '/premium') return;
    ui.setSidebar('premium');
    navigate('/', { replace: true });
  }, [location.pathname, navigate]);

  // /games/pvp/:id from a push of a multiplayer game
  useEffect(() => {
    const m = matchPath('/games/pvp/:id', location.pathname);
    if (!m) return;
    if (Number(m.params.id)) openMatch(Number(m.params.id));
    else ui.setSidebar('pvp');
    navigate('/', { replace: true });
  }, [location.pathname, navigate]);

  // /c/:chatId/m/:messageId: a link to a message of a group or channel
  useEffect(() => {
    const m = matchPath('/c/:chatId/m/:messageId', location.pathname);
    if (!m) return;
    const id = Number(m.params.chatId);
    const messageId = Number(m.params.messageId);
    if (id && messageId) setPendingJump({ chatId: id, messageId });
    navigate(id ? `/c/${id}` : '/', { replace: true });
  }, [location.pathname, navigate]);

  // /u/:username deep links, /u/:username/:messageId for a post of a public chat
  useEffect(() => {
    const m = matchPath('/u/:username/:messageId?', location.pathname);
    if (!m) return;
    const messageId = Number(m.params.messageId) || 0;
    get<{ type: 'user'; user: UserDTO } | { type: 'group'; chat: ChatDTO }>(`/api/resolve/${m.params.username}`)
      .then(async (r) => {
        if (r.type === 'user') {
          const c = await post<ChatDTO>('/api/chats/private', { userId: r.user.id });
          upsertChat(c);
          // «?start=…» on a bot's link: the Start button sends the parameter along
          const payload = new URLSearchParams(location.search).get('start');
          if (r.user.isBot && payload) useStore.setState({ botStart: { chatId: c.id, payload: payload.slice(0, 64) } });
          navigate(`/c/${c.id}`, { replace: true });
        } else {
          upsertChat(r.chat);
          if (messageId) setPendingJump({ chatId: r.chat.id, messageId });
          navigate(`/c/${r.chat.id}`, { replace: true });
        }
      })
      .catch((e) => {
        toastError(e);
        navigate('/', { replace: true });
      });
  }, [location.pathname, navigate]);

  // /addstickers/<token>: a shared sticker pack
  useEffect(() => {
    const m = matchPath('/addstickers/:token', location.pathname);
    if (!m) return;
    openStickerPack({ kind: 'token', token: m.params.token! });
    navigate('/', { replace: true });
  }, [location.pathname, navigate]);

  const joinMatch = matchPath('/join/:token', location.pathname);
  const callMatch = matchPath('/call/:token', location.pathname);

  return (
    <div ref={shell} className="app-shell">
      <Banners />
    <div className={`layout${chatId || ticketId ? ' has-chat' : ''}${info && chatId ? ' has-info' : ''}`}>
      <Sidebar activeChatId={chatId} activeTicketId={ticketId} />
      {!wide && <main className="main">
        {chatId ? (
          <ChatView key={chatId} chatId={chatId} threadId={threadId} />
        ) : ticketId ? (
          <TicketChat key={ticketId} ticketId={ticketId} />
        ) : (
          <div className="empty-main">
            <div className="empty-pill">
              <MessageCircle size={18} /> {t.main.selectChat}
            </div>
          </div>
        )}
      </main>}
      {!wide && chatId && info && <InfoPanel chatId={chatId} />}
      {adminOpen && (
        <Suspense fallback={null}>
          <AdminPanel />
        </Suspense>
      )}
      {joinMatch && <JoinModal token={joinMatch.params.token!} />}
      {callMatch && <JoinCallModal token={callMatch.params.token!} />}
      <StickerPackHost chatId={chatId} threadId={threadId} />
      <LinkConfirmHost />
      <BotAlertHost />
      <PayInvoiceHost />
    </div>
      <CallScreen />
      <GroupCallScreen />
      <PvpInviteHost />
      <IncomingPopup activeChatId={chatId} />
      <NotificationPopup />
      <NotificationCenter />
      <BindEmailGate />
      <GiftsHost />
    </div>
  );
}

const DISMISSED_KEY = 'tg_announcement_dismissed';

/**
 * Push notifications are off: offer to turn them on at every visit (closing the strip only hides it until the
 * next page load). A refusal in the browser settings cannot be undone from a page, so nothing is offered then.
 */
function useNotifyPrompt() {
  const me = useStore((s) => s.me);
  const publicUrl = useStore((s) => s.status?.publicUrl);
  const [off, setOff] = useState(false);
  const [closed, setClosed] = useState(false);
  const secure = secureUrl(publicUrl);
  const supported = pushSupported();

  useEffect(() => {
    if (!supported) return;
    let cancelled = false;
    currentSubscription()
      .then((sub) => !cancelled && setOff(!sub || Notification.permission !== 'granted'))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [supported]);

  const canAsk = supported ? off && notificationPermission() !== 'denied' : !!secure;
  return {
    visible: !!me && !me.impersonator && !closed && canAsk,
    secure: supported ? null : secure,
    dismiss: () => setClosed(true),
    async enable() {
      try {
        if (await enablePush()) {
          toast(t.settings.pushEnabled);
          setOff(false);
        } else {
          toast(notificationPermission() === 'denied' ? t.settings.pushDenied : t.settings.pushFailed);
          setClosed(true);
        }
      } catch (e) {
        toastError(e);
      }
    },
  };
}

/** Strips above the app: admin signed in as a user, the admin's announcement, a new version. */
function Banners() {
  const me = useStore((s) => s.me);
  const announcement = useStore((s) => s.status?.announcement ?? '');
  const update = useStore((s) => s.updateAvailable);
  const [dismissed, setDismissed] = useState(() => {
    try {
      return localStorage.getItem(DISMISSED_KEY) ?? '';
    } catch {
      return '';
    }
  });
  const showAnnouncement = !!announcement && announcement !== dismissed;
  const notify = useNotifyPrompt();
  const down = useSocketOffline();
  // a short drop (switching networks, a page coming back to life) is not worth a flash of red
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    if (!down) return setOffline(false);
    const timer = setTimeout(() => setOffline(true), 3000);
    return () => clearTimeout(timer);
  }, [down]);
  if (!me?.impersonator && !showAnnouncement && !update && !offline && !notify.visible) return null;
  return (
    <div className="banners">
      {offline && (
        <div className="banner offline" role="status">
          <WifiOff size={18} />
          <span>{t.banner.offline}</span>
        </div>
      )}
      {notify.visible && (
        <div className="banner">
          <Bell size={18} />
          <span>{notify.secure ? t.banner.enablePushSecure : t.banner.enablePush}</span>
          {notify.secure ? (
            <a className="btn small primary" href={notify.secure}>
              {t.settings.openSecure}
            </a>
          ) : (
            <button className="btn small primary" onClick={() => void notify.enable()}>
              {t.banner.enablePushButton}
            </button>
          )}
          <button className="icon-btn" aria-label={t.banner.dismiss} onClick={notify.dismiss}>
            <X size={16} />
          </button>
        </div>
      )}
      {me?.impersonator && (
        <div className="banner impersonation">
          <ShieldCheck size={18} />
          <span>{t.banner.impersonating(me.username)}</span>
          <button className="btn small" onClick={() => void returnToAdmin()}>
            <LogOut size={14} /> {t.banner.returnToAdmin}
          </button>
        </div>
      )}
      {update && (
        <div className="banner">
          <RefreshCw size={18} />
          <span>{t.banner.update(update)}</span>
          <button className="btn small" onClick={() => location.reload()}>
            {t.banner.updateButton}
          </button>
        </div>
      )}
      {showAnnouncement && (
        <div className="banner announcement">
          <Megaphone size={18} />
          <span className="pre-wrap">{announcement}</span>
          <button
            className="icon-btn"
            aria-label={t.banner.dismiss}
            onClick={() => {
              setDismissed(announcement);
              try {
                localStorage.setItem(DISMISSED_KEY, announcement);
              } catch {
                /* private mode */
              }
            }}
          >
            <X size={16} />
          </button>
        </div>
      )}
    </div>
  );
}

function JoinModal({ token }: { token: string }) {
  const navigate = useNavigate();
  const [preview, setPreview] = useState<InvitePreview | null>(null);
  const close = () => navigate('/', { replace: true });

  useEffect(() => {
    get<InvitePreview>(`/api/invite/${token}`)
      .then((p) => {
        if (p.isMember) navigate(`/c/${p.id}`, { replace: true });
        else setPreview(p);
      })
      .catch((e) => {
        toastError(e);
        close();
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  if (!preview) return null;
  return (
    <Modal onClose={close} className="join-modal">
      <div className="join-preview">
        <Avatar id={preview.id} name={preview.title} fileId={preview.avatarFileId} size={96} />
        <h2>{preview.title}</h2>
        <div className="muted-text">{chatMembersLabel({ type: preview.type, memberCount: preview.memberCount })}</div>
        {preview.description && <p className="join-desc">{preview.description}</p>}
        {(preview.approval || preview.requested) && (
          <div className="muted-text">{preview.requested ? t.invites.requestPending : t.invites.approvalNotice}</div>
        )}
        <div className="row gap">
          <button className="btn text" onClick={close}>
            {t.common.cancel}
          </button>
          {!preview.requested && (
            <button
              className="btn primary"
              onClick={async () => {
                try {
                  const r = await post<JoinResult>(`/api/invite/${token}`);
                  if ('requested' in r) {
                    toast(t.invites.requestSent);
                    close();
                    return;
                  }
                  upsertChat(r);
                  navigate(`/c/${r.id}`, { replace: true });
                } catch (e) {
                  toastError(e);
                }
              }}
            >
              {preview.approval ? t.invites.sendRequest : preview.type === 'channel' ? t.main.joinChannel : t.main.joinGroup}
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}
