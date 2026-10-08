import type { AppStatus, ChatDTO, FolderDTO, MessageDTO, PollDTO, ReactionsEvent, UserDTO } from '@timba/shared';
import { EV } from '@timba/shared';
import { useSyncExternalStore } from 'react';
import { type Socket, io } from 'socket.io-client';
import {
  addMessage,
  applyReactionsEvent,
  applyRemoteDraft,
  bootstrap,
  refreshMe,
  bumpMembers,
  clearTyping,
  loadChats,
  loadMessages,
  markReadLocal,
  patchChat,
  patchUser,
  removeChat,
  removeMessages,
  replaceMessage,
  resetSession,
  setFolders,
  syncDrafts,
  setTyping,
  updatePoll,
  upsertChat,
  useStore,
} from '../store';
import { API_BASE, get } from './api';
import { bindBotEvents } from './bots';
import { bindCallEvents } from './call';
import { bindGroupCallEvents } from './groupCall';
import { bindSupportEvents } from './support';
import { bindNotificationEvents } from './notifications';
import { bindStickerEvents } from './stickers';
import { bindPvpEvents } from './pvp';
import { prefetchLabels } from './labels';

let socket: Socket | null = null;

/** Whether the live connection is down; the banner reads it (messages still queue as pending until it is back). */
let offline = false;
const offlineListeners = new Set<() => void>();
function setOffline(value: boolean) {
  if (offline === value) return;
  offline = value;
  offlineListeners.forEach((fn) => fn());
}
export function useSocketOffline(): boolean {
  return useSyncExternalStore(
    (fn) => {
      offlineListeners.add(fn);
      return () => void offlineListeners.delete(fn);
    },
    () => offline,
  );
}
let navigateHome: () => void = () => {};
let activeChatId: () => number | null = () => null;

export function setNavigation(home: () => void, active: () => number | null) {
  navigateHome = home;
  activeChatId = active;
}

/** Leave the open chat (on a phone this shows the sidebar screen that was just chosen). */
export const goHome = () => navigateHome();

export function getSocket() {
  return socket;
}

export function connectSocket() {
  if (socket) return socket;
  const s = io(API_BASE || undefined, { withCredentials: true, transports: ['websocket', 'polling'] });
  socket = s;
  let connectedOnce = false;

  s.on('connect', () => {
    setOffline(false);
    reportActive();
    if (connectedOnce) {
      // resync after reconnect
      void loadChats().catch(() => {});
      void syncDrafts();
      const id = activeChatId();
      if (id) {
        void loadMessages(id).catch(() => {});
        // comments under a post that is open now: those written meanwhile come in too
        const post = /^\/c\/\d+\/t\/(\d+)/.exec(window.location.pathname)?.[1];
        if (post) void loadMessages(id, false, Number(post)).catch(() => {});
        s.emit('chat:watch', { chatId: id });
      }
    }
    connectedOnce = true;
  });

  s.on('disconnect', () => setOffline(true));

  s.on('connect_error', (err) => {
    setOffline(true);
    if (err.message === 'banned' || err.message === 'maintenance' || err.message === 'unauthorized') {
      disconnectSocket();
      if (err.message === 'unauthorized') resetSession();
      else void bootstrap();
    }
  });

  s.on(EV.messageNew, (m: MessageDTO) => {
    addMessage(m);
    if (m.senderId) clearTyping(m.chatId, m.senderId);
  });
  s.on(EV.messageEdit, (m: MessageDTO) => replaceMessage(m));
  s.on(EV.messageDelete, (d: { chatId: number; ids: number[] }) => removeMessages(d.chatId, d.ids));
  s.on(EV.messageRead, (d: { chatId: number; userId: number; lastReadId: number }) =>
    markReadLocal(d.chatId, d.userId, d.lastReadId),
  );
  s.on(EV.chatUpdate, (c: ChatDTO) => upsertChat(c));
  s.on(EV.chatRemoved, (d: { chatId: number }) => {
    const chat = useStore.getState().chats[d.chatId];
    if (chat && !chat.me.isMember && chat.type === 'group') {
      // previewing a group we are not in: only drop it if it was deleted
      get(`/api/chats/${d.chatId}`).catch(() => {
        removeChat(d.chatId);
        if (activeChatId() === d.chatId) navigateHome();
      });
      return;
    }
    removeChat(d.chatId);
    if (activeChatId() === d.chatId) navigateHome();
  });
  s.on(EV.membersChanged, (d: { chatId: number }) => bumpMembers(d.chatId));
  s.on(EV.pollUpdate, (p: PollDTO) => updatePoll(p));
  s.on(EV.reactions, (ev: ReactionsEvent) => applyReactionsEvent(ev));
  s.on(EV.foldersUpdate, (list: FolderDTO[]) => setFolders(list));
  s.on(EV.draft, (d: { key: string; text: string; at: number }) => applyRemoteDraft(d.key, d.text, d.at));
  s.on(EV.pinsChanged, (d: { chatId: number; pinned: MessageDTO[] }) => patchChat(d.chatId, { pinned: d.pinned }));
  s.on(EV.typing, (d: { chatId: number; userId: number; action?: string }) => setTyping(d.chatId, d.userId, d.action));
  s.on(EV.presence, (d: Pick<UserDTO, 'online' | 'lastSeenAt' | 'lastSeenApprox'> & { userId: number }) => {
    if (d.userId === useStore.getState().me?.id) return;
    patchUser(d.userId, { online: d.online, lastSeenAt: d.lastSeenAt, lastSeenApprox: d.lastSeenApprox ?? null });
  });
  s.on(EV.userUpdate, (u: UserDTO) => {
    // the own profile comes as seen by others; premium is the part that changes from outside
    if (u.id === useStore.getState().me?.id) void refreshMe();
    else patchUser(u.id, u);
    // an open profile shows captions and awards, which are not part of the public user
    useStore.setState((s) => ({ profileRev: s.profileRev + 1 }));
  });
  s.on(EV.accountBanned, (d: { reason: string; device?: boolean }) => {
    disconnectSocket();
    useStore.setState({ phase: 'banned', banReason: d.reason, banDevice: !!d.device });
  });
  s.on(EV.sessionRevoked, () => {
    disconnectSocket();
    resetSession();
  });
  bindCallEvents(s);
  bindGroupCallEvents(s);
  bindSupportEvents(s);
  bindNotificationEvents(s);
  bindStickerEvents(s);
  bindPvpEvents(s);
  bindBotEvents(s);
  s.on(EV.appStatus, (status: AppStatus) => {
    const st = useStore.getState();
    const prev = st.status;
    // "reload everywhere" from the admin panel
    if (prev && status.buildId > prev.buildId) return location.reload();
    // new texts from the admin panel: ready for the next start
    void prefetchLabels(status.labelsVersion);
    useStore.setState({
      status,
      updateAvailable: prev && prev.version !== status.version ? status.version : st.updateAvailable,
    });
    if (status.maintenance && !st.me?.isAdmin && !st.me?.impersonator) {
      disconnectSocket();
      useStore.setState({ phase: 'maintenance' });
    }
  });

  return s;
}

/** A visible tab reads messages live: the server then skips push notifications for this user. */
const isActive = () => document.visibilityState === 'visible';
let lastActive: boolean | null = null;
function reportActive(force = true) {
  const active = isActive();
  if (!force && active === lastActive) return;
  lastActive = active;
  socket?.emit('client:active', { active });
}
// phones freeze background tabs: do not wait for the next automatic attempt once the user is back
const kick = () => socket && !socket.connected && socket.connect();
const onVisibility = () => {
  reportActive(false);
  if (isActive()) kick();
};
document.addEventListener('visibilitychange', onVisibility);
window.addEventListener('online', kick);
window.addEventListener('pagehide', () => socket?.emit('client:active', { active: false }));

export function disconnectSocket() {
  setOffline(false);
  socket?.removeAllListeners();
  socket?.disconnect();
  socket = null;
}

let lastTyping = 0;
export type TypingAction = 'typing' | 'voice' | 'round';
let lastAction: TypingAction = 'typing';
export function emitTyping(chatId: number, action: TypingAction = 'typing') {
  const t = Date.now();
  if (t - lastTyping < 3000 && action === lastAction) return;
  lastTyping = t;
  lastAction = action;
  socket?.emit('typing', { chatId, action });
}

export function watchChat(chatId: number) {
  socket?.emit('chat:watch', { chatId });
}
