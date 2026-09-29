import type { TicketDTO, TicketDetailDTO, TicketMessageDTO } from '@timba/shared';
import { EV } from '@timba/shared';
import type { Socket } from 'socket.io-client';
import { create } from 'zustand';
import { useStore } from '../store';
import { get } from './api';

/**
 * Support tickets: the user's list and the open ticket, and the same for the admin's
 * "Поддержка" tab. Both follow the server's `support:ticket` events.
 */
interface SupportState {
  tickets: TicketDTO[] | null;
  open: TicketDetailDTO | null;
  /** the admin panel */
  adminTickets: TicketDTO[] | null;
  adminOpen: TicketDetailDTO | null;
  /** new answers in the user's own tickets (badge on "Настройки" and "Поддержка") */
  unread: number;
  /** the admin: tickets and top-ups waiting for them */
  adminBadge: number;
  /** the parts of it, for the sections of the admin panel */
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
  // the ticket on screen is read
  return { ...open, ...ticket, unread: 0, messages };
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

export function bindSupportEvents(s: Socket) {
  s.on('connect', refreshSupportBadge);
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
      const seen = st.adminOpen?.id === d.ticket.id;
      const ticket = seen ? { ...d.ticket, unread: 0 } : d.ticket;
      useSupport.setState({ adminTickets: merge(st.adminTickets, ticket), adminOpen: withMessage(st.adminOpen, ticket, d.message) });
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
