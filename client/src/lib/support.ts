import type { TicketDTO, TicketDetailDTO, TicketMessageDTO } from '@timba/shared';
import { EV, hasAdminPermission } from '@timba/shared';
import type { Socket } from 'socket.io-client';
import { create } from 'zustand';
import { ui, useStore } from '../store';
import { get, post } from './api';

/**
 * Support tickets: the user's list and the open ticket (Профиль → Поддержка), and the same for the admin, whose
 * tickets are the folder «Поддержка» of the chat list. Both follow the server's `support:ticket` events.
 */
interface SupportState {
  tickets: TicketDTO[] | null;
  open: TicketDetailDTO | null;
  /** the admin's folder «Поддержка»: every ticket */
  adminTickets: TicketDTO[] | null;
  adminOpen: TicketDetailDTO | null;
  /** new answers in the user's own tickets (badge on "Профиль" and "Поддержка") */
  unread: number;
  /** the admin: tickets and top-ups waiting for them */
  adminBadge: number;
  /** the parts of it: the folder shows the tickets, the admin panel the top-ups */
  adminSupport: number;
  adminTopups: number;
}

export const useSupport = create<SupportState>(() => ({
  tickets: null,
  open: null,
  adminTickets: null,
  adminOpen: null,
  unread: 0,
  adminBadge: 0,
  adminSupport: 0,
  adminTopups: 0,
}));

function merge(list: TicketDTO[] | null, ticket: TicketDTO) {
  if (!list) return list;
  return [ticket, ...list.filter((x) => x.id !== ticket.id)].sort((a, b) => b.updatedAt - a.updatedAt);
}

function withMessage(open: TicketDetailDTO | null, ticket: TicketDTO, message?: TicketMessageDTO): TicketDetailDTO | null {
  if (!open || open.id !== ticket.id) return open;
  const messages = message && !open.messages.some((m) => m.id === message.id) ? [...open.messages, message] : open.messages;
  return { ...open, ...ticket, messages };
}

let badgeTimer: ReturnType<typeof setTimeout> | null = null;

/** Ask the server for the counters again (a moment later, so a burst of events costs one request). */
export function refreshSupportBadge() {
  if (badgeTimer) clearTimeout(badgeTimer);
  badgeTimer = setTimeout(() => {
    get<{ unread: number; admin: number; adminSupport: number; adminTopups: number }>('/api/support/badge')
      .then((b) => useSupport.setState({ unread: b.unread, adminBadge: b.admin, adminSupport: b.adminSupport, adminTopups: b.adminTopups }))
      .catch(() => {});
  }, 400);
}

let loadingAll: Promise<void> | null = null;

/** The admin's folder: every ticket, loaded when the app opens and again after the connection came back. */
export function loadAdminSupport(): Promise<void> {
  loadingAll ??= get<{ tickets: TicketDTO[] }>('/api/admin/support/tickets?status=all')
    .then((r) => useSupport.setState({ adminTickets: [...r.tickets].sort((a, b) => b.updatedAt - a.updatedAt) }))
    .catch(() => {
      /* the folder shows what it has; the next event or visit tries again */
    })
    .finally(() => {
      loadingAll = null;
    });
  return loadingAll;
}

/** The ticket is in front of the operator: what came into it meanwhile is read, here and on their other devices. */
export function markAdminTicketRead(id: number) {
  const st = useSupport.getState();
  useSupport.setState({
    adminTickets: st.adminTickets?.map((x) => (x.id === id && x.unread ? { ...x, unread: 0 } : x)) ?? null,
    adminOpen: st.adminOpen?.id === id && st.adminOpen.unread ? { ...st.adminOpen, unread: 0 } : st.adminOpen,
  });
  post(`/api/admin/support/tickets/${id}/read`)
    .then(refreshSupportBadge)
    .catch(() => {});
}

export function bindSupportEvents(s: Socket) {
  s.on('connect', () => {
    refreshSupportBadge();
    // what happened while the connection was down
    if (hasAdminPermission(useStore.getState().me, 'support')) void loadAdminSupport();
  });
  s.on(EV.supportTicket, (d: { ticket?: TicketDTO; message?: TicketMessageDTO; admin?: boolean; deleted?: number }) => {
    const st = useSupport.getState();
    if (d.deleted) {
      const drop = (list: TicketDTO[] | null) => list?.filter((x) => x.id !== d.deleted) ?? null;
      if (d.admin) {
        useSupport.setState({ adminTickets: drop(st.adminTickets), adminOpen: st.adminOpen?.id === d.deleted ? null : st.adminOpen });
      } else {
        useSupport.setState({ tickets: drop(st.tickets), open: st.open?.id === d.deleted ? null : st.open });
      }
      refreshSupportBadge();
      return;
    }
    if (!d.ticket) return;
    if (d.admin) {
      // an operator who is looking at the ticket has read what came into it (a page in the background has not)
      const seen = st.adminOpen?.id === d.ticket.id && document.visibilityState === 'visible';
      const ticket = seen ? { ...d.ticket, unread: 0 } : d.ticket;
      useSupport.setState({ adminTickets: merge(st.adminTickets, ticket), adminOpen: withMessage(st.adminOpen, ticket, d.message) });
      if (seen && d.ticket.unread) markAdminTicketRead(ticket.id);
    } else {
      const seen = st.open?.id === d.ticket.id;
      const ticket = seen ? { ...d.ticket, unread: 0 } : d.ticket;
      useSupport.setState({ tickets: merge(st.tickets, ticket), open: withMessage(st.open, ticket, d.message) });
    }
    refreshSupportBadge();
  });
  // the admin: payment checks arrive (and get decided) as support notifications
  s.on(EV.notification, () => useStore.getState().me?.isAdmin && refreshSupportBadge());
}

/** Unanswered tickets for the badge on "Поддержка" in the settings. */
export const supportUnread = (tickets: TicketDTO[] | null) => (tickets ?? []).reduce((n, x) => n + x.unread, 0);

/** The folder «Поддержка» of the chat list is for support-privileged admins: regular users keep their tickets in the profile. */
export const useSupportFolder = () => useStore((s) => hasAdminPermission(s.me, 'support'));

/** The number on the admin's folder «Поддержка»: tickets with new messages and the ones waiting for an operator. */
export const useSupportFolderBadge = () => useSupport((s) => s.adminSupport);

/** «Профиль → Поддержка» of the admin, and a push about a ticket: the folder of the tickets in the chat list. */
export function openSupportFolder() {
  ui.setFolderTab('support');
  ui.setSidebar('chats');
}
