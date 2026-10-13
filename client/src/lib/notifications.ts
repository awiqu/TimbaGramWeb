import type { NotificationDTO, NotificationEvent, NotificationKind, NotificationUnread } from '@timba/shared';
import { EV } from '@timba/shared';
import type { Socket } from 'socket.io-client';
import { create } from 'zustand';
import { get } from './api';

/**
 * Notifications of the bank (transfers, top-ups, Премиум) and of support (the admin's tickets and
 * payment checks). They used to be chats with the accounts «ТимбаКоины» and «Поддержка».
 */
interface NotificationsState {
  unread: NotificationUnread;
  lists: Record<NotificationKind, NotificationDTO[] | null>;
}

export const useNotifications = create<NotificationsState>(() => ({
  unread: { bank: 0, support: 0 },
  lists: { bank: null, support: null },
}));

export const useNotificationsUnread = (kind: NotificationKind) => useNotifications((s) => s.unread[kind]);

export function refreshNotificationsUnread() {
  get<NotificationUnread>('/api/notifications/unread')
    .then((unread) => useNotifications.setState({ unread }))
    .catch(() => {});
}

/**
 * What the open app shows about notifications without a trip through Settings: a card over the screen for a new one
 * (components/NotificationCenter.tsx) and a sheet with the lists that closes with a tap outside.
 */
export const useNotifyUi = create<{ popup: NotificationDTO | null; seq: number; center: NotificationKind | null }>(() => ({
  popup: null,
  seq: 0,
  center: null,
}));

export const openNotifications = (kind: NotificationKind = 'bank') => useNotifyUi.setState({ center: kind, popup: null });
export const closeNotifications = () => useNotifyUi.setState({ center: null });
export const hideNotifyPopup = () => useNotifyUi.setState({ popup: null });

/** Total unread over the bank and the support (for the bell in the chat list). */
export const useAllNotificationsUnread = () => useNotifications((s) => s.unread.bank + s.unread.support);

export function bindNotificationEvents(s: Socket) {
  s.on('connect', refreshNotificationsUnread);
  s.on(EV.notification, (d: NotificationEvent) => {
    const st = useNotifications.getState();
    const n = d.notification;
    const lists = { ...st.lists };
    if (n) {
      const list = lists[n.kind];
      if (list) lists[n.kind] = list.some((x) => x.id === n.id) ? list.map((x) => (x.id === n.id ? n : x)) : [n, ...list];
    }
    useNotifications.setState({ lists, ...(d.unread ? { unread: d.unread } : {}) });
    // a fresh one (not the new state of an old payment check) while the app is in front: a card over the screen
    const ui = useNotifyUi.getState();
    if (n && !n.read && Date.now() - n.createdAt < 30_000 && document.visibilityState === 'visible' && ui.center !== n.kind) {
      useNotifyUi.setState({ popup: n, seq: ui.seq + 1 });
    }
  });
}
