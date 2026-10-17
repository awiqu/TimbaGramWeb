import type { TicketDTO } from '@timba/shared';
import { stripFormatting } from '@timba/shared';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { chatListTime, fullName } from '../lib/format';
import { loadAdminSupport, useSupport } from '../lib/support';
import { t } from '../strings';
import { StatusBadge } from './Support';
import { Avatar } from './ui';
import { UserName } from './UserName';

/**
 * The admin's folder «Поддержка» in the chat list: every ticket as a chat with the person who wrote it (their picture,
 * the last message, the time, a badge). The tickets that wait for an operator come first; the closed ones are one
 * tap away.
 */

/** Who wrote the last message, for the line of the list: the operator is the admin, so «Вы». */
function lastAuthor(ticket: TicketDTO) {
  const a = ticket.lastMessage?.author;
  if (a === 'support') return `${t.tickets.support}: `;
  if (a === 'operator') return `${t.tickets.you}: `;
  return '';
}

const TicketRow = memo(function TicketRow({ ticket, active, onOpen }: { ticket: TicketDTO; active: boolean; onOpen: (id: number) => void }) {
  const last = ticket.lastMessage;
  const user = ticket.user;
  const text = (last ? stripFormatting(last.text) : ticket.subject).replace(/\s+/g, ' ').trim();
  const who = lastAuthor(ticket);
  return (
    <button className={`chat-item chat-row ticket-row${active ? ' active' : ''}`} onClick={() => onOpen(ticket.id)}>
      {user && <Avatar id={user.id} name={fullName(user)} fileId={user.avatarFileId} online={user.online} size={58} />}
      <div className="chat-item-body">
        <div className="chat-item-top">
          <span className="chat-item-title">
            {user && <UserName user={user} botTag={false} />}
            <span className="ticket-sub"> · №{ticket.id}</span>
          </span>
          <span className="chat-item-time">{chatListTime(ticket.updatedAt)}</span>
        </div>
        <div className="chat-item-bottom">
          {/* the state leads the line, the last message goes on after it (and under it) */}
          <span className="chat-item-preview">
            <StatusBadge status={ticket.status} />
            {who && <span className="sender">{who}</span>}
            {text}
          </span>
          {ticket.unread > 0 && <span className="badge">{ticket.unread > 99 ? '99+' : ticket.unread}</span>}
        </div>
      </div>
    </button>
  );
});

const matches = (x: TicketDTO, q: string) =>
  String(x.id) === q.replace(/^№/, '') ||
  x.subject.toLowerCase().includes(q) ||
  (t.tickets.types[x.type] ?? '').toLowerCase().includes(q) ||
  !!x.user?.username.toLowerCase().includes(q) ||
  (!!x.user && fullName(x.user).toLowerCase().includes(q)) ||
  !!x.lastMessage?.text.toLowerCase().includes(q);

/** The list under the search box while the folder is open (the box filters the tickets). */
export function SupportFolder({ query, activeId }: { query: string; activeId: number | null }) {
  const list = useSupport((s) => s.adminTickets);
  const navigate = useNavigate();
  const [filter, setFilter] = useState<'active' | 'closed'>('active');

  useEffect(() => {
    if (!list) void loadAdminSupport();
  }, [list]);

  const q = query.trim().toLowerCase().replace(/^@/, '');
  const rows = useMemo(() => {
    const all = list ?? [];
    if (q) return all.filter((x) => matches(x, q));
    return all.filter((x) => (filter === 'closed') === (x.status === 'closed'));
  }, [list, q, filter]);

  const open = useCallback((id: number) => navigate(`/support/${id}`), [navigate]);
  const waiting = !q && filter === 'active' ? rows.filter((x) => x.status === 'operator') : [];
  const rest = waiting.length ? rows.filter((x) => x.status !== 'operator') : rows;
  const row = (x: TicketDTO) => <TicketRow key={x.id} ticket={x} active={x.id === activeId} onOpen={open} />;

  if (!list) return <div className="list-hint">{t.common.loading}</div>;
  return (
    <>
      {!q && (
        <div className="support-filter">
          {(['active', 'closed'] as const).map((f) => (
            <button key={f} className={`pill${filter === f ? ' on' : ''}`} onClick={() => setFilter(f)}>
              {f === 'active' ? t.tickets.filterActive : t.tickets.filterClosed}
            </button>
          ))}
        </div>
      )}
      {waiting.length > 0 && (
        <>
          <div className="list-section">{t.tickets.waitingSection}</div>
          {waiting.map(row)}
          {rest.length > 0 && <div className="list-section">{t.tickets.otherSection}</div>}
        </>
      )}
      {rest.map(row)}
      {!rows.length && <div className="list-hint">{q ? t.common.nothingFound : t.tickets.empty}</div>}
    </>
  );
}
