import type { TicketDetailDTO, TicketMessageDTO } from '@timba/shared';
import { ArrowLeft, Bot, Check, Headset, Lock, MoreVertical, Send, Trash2, UserRound, X } from 'lucide-react';
import { type ReactNode, Suspense, memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { del, get, post } from '../lib/api';
import { dayLabel, fullName, timeHM } from '../lib/format';
import { lazyNamed } from '../lib/lazy';
import { markAdminTicketRead, refreshSupportBadge, useSupport } from '../lib/support';
import { useSwipeBack } from '../lib/swipeBack';
import { toast, toastError } from '../store';
import { t } from '../strings';
import { RichText } from './MessageBubble';
import { Avatar, Confirm, ContextMenu, type MenuItem, Spinner } from './ui';
import { UserName } from './UserName';

// the admin's card of a user is loaded when it is opened
const AdminUserModal = lazyNamed(() => import('./AdminUser'), 'AdminUserModal');

/**
 * A ticket for the operator, as a chat with the person who wrote it: the messages in the bubbles of the chats, the
 * field of a chat to answer in, and the extras of a ticket: its state under the header, the user's card, closing
 * and deleting. The operator answers; the answers of the automatic support are marked.
 */

/** messages of one author that follow each other closely are a run: one name, the tail only on the last bubble */
const RUN_MS = 5 * 60_000;

const TicketBubble = memo(function TicketBubble({ m, first, last }: { m: TicketMessageDTO; first: boolean; last: boolean }) {
  // the operator's own answers are "mine", those of the user are on the left
  const mine = m.author !== 'user';
  return (
    <div className={`msg-row ${mine ? 'out' : 'in'}${first ? ' first' : ''}${last ? ' last' : ''}`}>
      <div className="msg-shift">
        <div className="swipe-wrap">
          <div className="bubble-stack">
            <div className="bubble">
              {m.author === 'support' && first && <div className="msg-sender ticket-who">{t.tickets.supportAuto}</div>}
              <div className="msg-text">
                <RichText text={m.text} />
                <span className="msg-time">{timeHM(m.createdAt)}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
});

function Thread({ ticket }: { ticket: TicketDetailDTO }) {
  const rows: ReactNode[] = [];
  const list = ticket.messages;
  const joins = (a: TicketMessageDTO, b: TicketMessageDTO) => a.author === b.author && b.createdAt - a.createdAt < RUN_MS && dayLabel(a.createdAt) === dayLabel(b.createdAt);
  let prevDay = '';
  list.forEach((m, i) => {
    const day = dayLabel(m.createdAt);
    if (day !== prevDay) {
      rows.push(
        <div className="day-sep" key={`d${m.id}`}>
          <span>{day}</span>
        </div>,
      );
      prevDay = day;
    }
    if (m.author === 'system') {
      rows.push(
        <div className="service-row" key={m.id}>
          <span className="service-pill">{m.text}</span>
        </div>,
      );
      return;
    }
    const prev = list[i - 1];
    const next = list[i + 1];
    rows.push(<TicketBubble key={m.id} m={m} first={!prev || !joins(prev, m)} last={!next || !joins(m, next)} />);
  });
  return (
    <div className="messages scroll">
      <div className="messages-inner">
        {rows}
        {ticket.typing && (
          <div className="msg-row out first last">
            <div className="msg-shift">
              <div className="swipe-wrap">
                <div className="bubble-stack">
                  <div className="bubble ticket-typing-bubble" aria-label={t.tickets.typing}>
                    <span className="ticket-dots">
                      <i />
                      <i />
                      <i />
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/** The field of a chat: it grows with the text, Enter sends on a computer and breaks the line on a phone. */
function TicketComposer({ onSend }: { onSend: (text: string) => Promise<void> }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const ready = !!text.trim() && !busy;

  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [text]);

  const send = async () => {
    const v = text.trim();
    if (!v || busy) return;
    setBusy(true);
    try {
      await onSend(v);
      setText('');
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
      // a phone keeps the keyboard up for the next message
      area.current?.focus({ preventScroll: true });
    }
  };

  return (
    <div className="composer-shell">
      <div className="composer-wrap">
        <div className="composer">
          <textarea
            ref={area}
            rows={1}
            value={text}
            maxLength={4000}
            enterKeyHint="send"
            placeholder={t.tickets.replyPlaceholder}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !('ontouchstart' in window)) {
                e.preventDefault();
                void send();
              }
            }}
          />
          <button
            className={`send-btn${ready ? ' ready' : ''}`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => void send()}
            disabled={!ready}
            aria-label={t.tickets.sendReply}
          >
            <Send size={20} />
          </button>
        </div>
      </div>
    </div>
  );
}

const API = '/api/admin/support/tickets';

export default function TicketChat({ ticketId }: { ticketId: number }) {
  const navigate = useNavigate();
  const open = useSupport((s) => s.adminOpen);
  const ticket = open?.id === ticketId ? open : null;
  const viewRef = useRef<HTMLDivElement>(null);
  const loaded = useRef(false);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [confirm, setConfirm] = useState<'close' | 'delete' | null>(null);
  const [profileId, setProfileId] = useState<number | null>(null);

  useSwipeBack(viewRef, () => navigate('/'), true);

  // the whole thread comes when the ticket is opened; the server counts what was in it as read
  useEffect(() => {
    let gone = false;
    loaded.current = false;
    if (useSupport.getState().adminOpen?.id !== ticketId) useSupport.setState({ adminOpen: null });
    get<TicketDetailDTO>(`${API}/${ticketId}`)
      .then((tk) => {
        if (gone) return;
        loaded.current = true;
        const st = useSupport.getState();
        useSupport.setState({ adminOpen: tk, adminTickets: st.adminTickets?.map((x) => (x.id === tk.id ? { ...x, unread: 0 } : x)) ?? null });
        refreshSupportBadge();
      })
      .catch((e) => {
        if (gone) return;
        toastError(e);
        navigate('/', { replace: true });
      });
    return () => {
      gone = true;
      useSupport.setState({ adminOpen: null });
    };
  }, [ticketId, navigate]);

  // the ticket was deleted while it was open
  useEffect(() => {
    if (loaded.current && !open) {
      toast(t.tickets.deleted);
      navigate('/', { replace: true });
    }
  }, [open, navigate]);

  // answers that came while the page was in the background are read when it is back
  useEffect(() => {
    const back = () => {
      const tk = useSupport.getState().adminOpen;
      if (document.visibilityState === 'visible' && tk?.id === ticketId && tk.unread) markAdminTicketRead(ticketId);
    };
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, [ticketId]);

  const send = async (text: string) => {
    const m = await post<TicketMessageDTO>(`${API}/${ticketId}/messages`, { text });
    // shown at once; the same message also comes by the socket and is not added twice
    const st = useSupport.getState();
    if (st.adminOpen?.id === ticketId && !st.adminOpen.messages.some((x) => x.id === m.id)) {
      useSupport.setState({ adminOpen: { ...st.adminOpen, messages: [...st.adminOpen.messages, m] } });
    }
  };
  const close = () => void post(`${API}/${ticketId}/close`).catch(toastError);
  const remove = async () => {
    try {
      await del(`${API}/${ticketId}`);
      toast(t.tickets.deleted);
    } catch (e) {
      toastError(e);
    }
  };

  const user = ticket?.user;
  const items: MenuItem[] = [];
  if (ticket) {
    if (user) items.push({ label: t.tickets.openProfile, icon: <UserRound size={18} />, onClick: () => setProfileId(user.id) });
    if (ticket.status !== 'closed') items.push({ label: t.tickets.close, icon: <X size={18} />, onClick: () => setConfirm('close') });
    items.push({ label: t.tickets.delete, icon: <Trash2 size={18} />, danger: true, onClick: () => setConfirm('delete') });
  }

  // what is going on and what can be done, under the header
  const bar =
    ticket &&
    (ticket.status === 'open'
      ? { icon: <Bot size={18} />, text: t.tickets.barAdminOpen }
      : ticket.status === 'operator'
        ? { icon: <Headset size={18} />, text: t.tickets.barAdminWaiting }
        : ticket.status === 'answered'
          ? { icon: <Check size={18} />, text: t.tickets.barAdminAnswered, action: { label: t.tickets.closeShort, run: () => setConfirm('close') } }
          : { icon: <Lock size={18} />, text: t.tickets.barAdminClosed });

  return (
    <div className="chat-view ticket-chat" ref={viewRef}>
      <header className="chat-head">
        <button className="icon-btn back-btn" onClick={() => navigate('/')} aria-label={t.common.back}>
          <ArrowLeft size={22} />
        </button>
        <div className="chat-head-main" onClick={() => user && setProfileId(user.id)} title={t.tickets.openProfile}>
          {user && <Avatar id={user.id} name={fullName(user)} fileId={user.avatarFileId} online={user.online} size={42} />}
          <div className="chat-head-text">
            <div className="chat-head-title">{user ? <UserName user={user} botTag={false} /> : t.tickets.ticketTitle(ticketId)}</div>
            <div className="chat-head-sub">
              {ticket?.typing ? (
                <span className="accent">{t.tickets.typing}</span>
              ) : ticket ? (
                `№${ticket.id} · ${t.tickets.types[ticket.type] ?? ''}`
              ) : null}
            </div>
          </div>
        </div>
        {ticket && (
          <button
            className="icon-btn"
            aria-label={t.tickets.menu}
            title={t.tickets.menu}
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              setMenu({ x: r.right, y: r.bottom + 6 });
            }}
          >
            <MoreVertical size={22} />
          </button>
        )}
      </header>

      {bar && (
        <div className={`ticket-bar ${ticket!.status}`}>
          <span className="ticket-bar-icon">{bar.icon}</span>
          <span className="ticket-bar-text">{bar.text}</span>
          {'action' in bar && bar.action && (
            <button className="ticket-bar-btn" onClick={bar.action.run}>
              <Check size={16} /> {bar.action.label}
            </button>
          )}
        </div>
      )}

      {ticket ? (
        <Thread ticket={ticket} />
      ) : (
        <div className="messages">
          <div className="empty-chat">
            <Spinner />
          </div>
        </div>
      )}

      <footer className="chat-foot">{ticket && <TicketComposer onSend={send} />}</footer>

      {menu && <ContextMenu x={menu.x} y={menu.y} items={items} onClose={() => setMenu(null)} />}
      {profileId && (
        <Suspense fallback={null}>
          <AdminUserModal userId={profileId} onClose={() => setProfileId(null)} />
        </Suspense>
      )}
      {confirm === 'close' && (
        <Confirm title={t.tickets.closeTitle} text={t.tickets.closeText} confirmLabel={t.tickets.close} onClose={() => setConfirm(null)} onConfirm={close} />
      )}
      {confirm === 'delete' && (
        <Confirm
          title={t.tickets.deleteTitle}
          text={t.tickets.deleteText}
          confirmLabel={t.common.delete}
          danger
          onClose={() => setConfirm(null)}
          onConfirm={() => void remove()}
        />
      )}
    </div>
  );
}
