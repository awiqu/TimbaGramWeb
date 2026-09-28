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
  });
}
