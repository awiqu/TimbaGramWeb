import type { TicketDTO, TicketDetailDTO, TicketMessageDTO } from '@timba/shared';
import { EV } from '@timba/shared';
import type { Socket } from 'socket.io-client';
import { create } from 'zustand';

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
  adminBadge: number;
}

export const useSupport = create<SupportState>(() => ({ tickets: null, open: null, adminTickets: null, adminOpen: null, adminBadge: 0 }));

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

export function bindSupportEvents(s: Socket) {
  s.on(EV.supportTicket, (d: { ticket: TicketDTO; message?: TicketMessageDTO; admin?: boolean }) => {
    const st = useSupport.getState();
    if (d.admin) {
      const seen = st.adminOpen?.id === d.ticket.id;
      const ticket = seen ? { ...d.ticket, unread: 0 } : d.ticket;
      useSupport.setState({
        adminTickets: merge(st.adminTickets, ticket),
        adminOpen: withMessage(st.adminOpen, ticket, d.message),
        adminBadge: st.adminBadge + (!seen && d.message?.author === 'user' ? 1 : 0),
      });
      return;
    }
    const seen = st.open?.id === d.ticket.id;
    const ticket = seen ? { ...d.ticket, unread: 0 } : d.ticket;
    useSupport.setState({ tickets: merge(st.tickets, ticket), open: withMessage(st.open, ticket, d.message) });
  });
}

/** Unanswered tickets for the badge on "Поддержка" in the settings. */
export const supportUnread = (tickets: TicketDTO[] | null) => (tickets ?? []).reduce((n, x) => n + x.unread, 0);
