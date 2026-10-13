import type { TicketDTO, TicketDetailDTO, TicketMessageDTO, TicketType } from '@timba/shared';
import { TICKET_TYPES } from '@timba/shared';
import { Bell, Headset, LifeBuoy, Plus, Send, Trash2, X } from 'lucide-react';
import { Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { del, get, post } from '../lib/api';
import { chatListTime, dayLabel, fullName, timeHM } from '../lib/format';
import { openNotifications, useNotificationsUnread } from '../lib/notifications';
import { refreshSupportBadge, useSupport } from '../lib/support';
import { toast, toastError, ui, useStore } from '../store';
import { t } from '../strings';
import { lazyNamed } from '../lib/lazy';
import { Avatar, Confirm, Spinner } from './ui';
import { UserName } from './UserName';

// the admin's card of a user is loaded when it is opened
const AdminUserModal = lazyNamed(() => import('./AdminUser'), 'AdminUserModal');

const statusLabel = (s: TicketDTO['status']) => t.tickets.status[s];

function StatusBadge({ status }: { status: TicketDTO['status'] }) {
  return <span className={`ticket-status ${status}`}>{statusLabel(status)}</span>;
}

/** Settings → Поддержка: the list of tickets; the very first visit goes straight to a new one. */
export function SupportHome() {
  const tickets = useSupport((s) => s.tickets);
  const isAdmin = useStore((s) => !!s.me?.isAdmin);
  const unreadNotes = useNotificationsUnread('support');

  useEffect(() => {
    get<TicketDTO[]>('/api/support/tickets')
      .then((list) => {
        useSupport.setState({ tickets: list });
        // the admin comes here for the notifications as well
        if (!list.length && !useStore.getState().me?.isAdmin) ui.setSidebar('supportNew');
      })
      .catch(toastError);
  }, []);

  if (!tickets) return <Spinner />;
  return (
    <div className="support-home">
      <div className="support-intro">
        <LifeBuoy size={40} className="accent" />
        <p className="muted-text">{t.tickets.intro}</p>
        <button className="btn primary" onClick={() => ui.setSidebar('supportNew')}>
          <Plus size={18} /> {t.tickets.new}
        </button>
      </div>
      {isAdmin && (
        <div className="menu-list coins-menu">
          <button onClick={() => openNotifications('support')}>
            <Bell size={22} /> {t.notify.supportTitle}
            {unreadNotes > 0 && <span className="badge">{unreadNotes}</span>}
          </button>
        </div>
      )}
      <div className="settings-caption">{t.tickets.mine}</div>
      <div className="ticket-list">
        {tickets.map((x) => (
          <TicketItem key={x.id} ticket={x} onOpen={() => openTicket(x.id)} />
        ))}
      </div>
    </div>
  );
}

function openTicket(id: number) {
  useSupport.setState({ open: null });
  useStore.setState({ supportTicketId: id });
  ui.setSidebar('supportTicket');
}

function TicketItem({ ticket, onOpen, showUser }: { ticket: TicketDTO; onOpen: () => void; showUser?: boolean }) {
  const last = ticket.lastMessage;
  return (
    <button className={`ticket-item${ticket.unread ? ' unread' : ''}`} onClick={onOpen}>
      {showUser && ticket.user && <Avatar id={ticket.user.id} name={fullName(ticket.user)} fileId={ticket.user.avatarFileId} size={40} />}
      <div className="ticket-item-main">
        <div className="ticket-item-top">
          <b>{showUser && ticket.user ? <UserName user={ticket.user} /> : ticket.subject}</b>
          <small className="muted-text">{chatListTime(ticket.updatedAt)}</small>
        </div>
        {showUser && <div className="ticket-item-subject">{ticket.subject}</div>}
        <div className="ticket-item-bottom">
          <span className="muted-text">
            №{ticket.id} · {t.tickets.types[ticket.type]}
            {last ? ` · ${last.author === 'user' ? `${t.tickets.you}: ` : ''}${last.text}` : ''}
          </span>
          {ticket.unread > 0 ? <span className="badge">{ticket.unread}</span> : <StatusBadge status={ticket.status} />}
        </div>
      </div>
    </button>
  );
}

/** A new ticket: the type and a description. */
export function SupportNew() {
  const [type, setType] = useState<TicketType | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const hasTickets = !!useSupport((s) => s.tickets?.length);

  const submit = async () => {
    if (!type) return;
    setBusy(true);
    try {
      const ticket = await post<TicketDetailDTO>('/api/support/tickets', { type, text: text.trim() });
      const st = useSupport.getState();
      useSupport.setState({ tickets: [ticket, ...(st.tickets ?? [])], open: ticket });
      useStore.setState({ supportTicketId: ticket.id });
      ui.setSidebar('supportTicket');
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="form-pad">
      {!hasTickets && (
        <div className="support-intro">
          <LifeBuoy size={40} className="accent" />
          <p className="muted-text">{t.tickets.firstIntro}</p>
        </div>
      )}
      <div className="settings-caption">{t.tickets.typeTitle}</div>
      <div className="pill-row ticket-types">
        {TICKET_TYPES.map((k) => (
          <button key={k} className={`pill${type === k ? ' on' : ''}`} onClick={() => setType(k)}>
            {t.tickets.types[k]}
          </button>
        ))}
      </div>
      <label className="field">
        <span>{t.tickets.describe}</span>
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={6} maxLength={4000} placeholder={t.tickets.describePlaceholder} />
      </label>
      <button className="btn primary block" disabled={!type || text.trim().length < 5 || busy} onClick={() => void submit()}>
        {busy ? '…' : t.tickets.send}
      </button>
      {!type && <small className="muted-text">{t.tickets.pickType}</small>}
    </div>
  );
}

/** Messages of a ticket: the user's on the right, support and the operator on the left. */
function Thread({ ticket, asOperator }: { ticket: TicketDetailDTO; asOperator?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    ref.current?.scrollTo({ top: ref.current.scrollHeight });
  }, [ticket.messages.length, ticket.typing]);

  let prevDay = '';
  return (
    <div className="ticket-thread scroll" ref={ref}>
      {ticket.messages.map((m) => {
        const day = dayLabel(m.createdAt);
        const sep = day !== prevDay;
        prevDay = day;
        return (
          <div key={m.id}>
            {sep && (
              <div className="day-sep">
                <span>{day}</span>
              </div>
            )}
            <TicketMessage m={m} asOperator={asOperator} />
          </div>
        );
      })}
      {ticket.typing && <div className="ticket-typing muted-text">{t.tickets.typing}</div>}
    </div>
  );
}

function TicketMessage({ m, asOperator }: { m: TicketMessageDTO; asOperator?: boolean }) {
  if (m.author === 'system') return <div className="ticket-system">{m.text}</div>;
  const mine = asOperator ? m.author !== 'user' : m.author === 'user';
  const who = m.author === 'operator' ? t.tickets.operator : m.author === 'support' ? t.tickets.support : null;
  return (
    <div className={`ticket-msg ${mine ? 'mine' : ''} ${m.author}`}>
      {who && !mine && <b className="ticket-msg-who">{who}</b>}
      {who && mine && asOperator && <b className="ticket-msg-who">{who}</b>}
      <div className="pre-wrap">{m.text}</div>
      <small>{timeHM(m.createdAt)}</small>
    </div>
  );
}

function ReplyBox({ onSend, disabled }: { onSend: (text: string) => Promise<void>; disabled?: boolean }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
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
    }
  };
  return (
    <div className="ticket-reply">
      <textarea
        value={text}
        rows={1}
        maxLength={4000}
        disabled={disabled}
        placeholder={t.tickets.replyPlaceholder}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !('ontouchstart' in window)) {
            e.preventDefault();
            void send();
          }
        }}
      />
      <button className="icon-btn accent" disabled={!text.trim() || busy} onClick={() => void send()} aria-label={t.tickets.sendReply}>
        <Send size={22} />
      </button>
    </div>
  );
}

/** One ticket for its author: the thread, a reply box and "Позвать оператора" at the bottom. */
export function SupportTicket() {
  const id = useStore((s) => s.supportTicketId);
  const ticket = useSupport((s) => s.open);
  const [confirmClose, setConfirmClose] = useState(false);

  useEffect(() => {
    if (!id) return ui.setSidebar('support');
    get<TicketDetailDTO>(`/api/support/tickets/${id}`)
      .then((tk) => {
        const st = useSupport.getState();
        useSupport.setState({ open: tk, tickets: st.tickets?.map((x) => (x.id === tk.id ? { ...x, unread: 0 } : x)) ?? null });
        refreshSupportBadge();
      })
      .catch((e) => {
        toastError(e);
        ui.setSidebar('support');
      });
    return () => useSupport.setState({ open: null });
  }, [id]);

  if (!ticket || ticket.id !== id) return <Spinner />;

  const callOperator = async () => {
    try {
      await post(`/api/support/tickets/${ticket.id}/operator`);
    } catch (e) {
      toastError(e);
    }
  };

  return (
    <div className="ticket-view">
      <div className="ticket-head">
        <div className="ticket-head-text">
          <b>{ticket.subject}</b>
          <small className="muted-text">
            {t.tickets.types[ticket.type]} · <StatusBadge status={ticket.status} />
          </small>
        </div>
        {ticket.status !== 'closed' && (
          <button className="icon-btn" onClick={() => setConfirmClose(true)} title={t.tickets.close} aria-label={t.tickets.close}>
            <X size={20} />
          </button>
        )}
      </div>
      <Thread ticket={ticket} />
      <ReplyBox onSend={async (text) => void (await post(`/api/support/tickets/${ticket.id}/messages`, { text }))} />
      <div className="ticket-operator">
        {ticket.status === 'operator' ? (
          <small className="muted-text">
            <Headset size={16} /> {t.tickets.operatorWaiting}
          </small>
        ) : (
          <button className="btn block" onClick={() => void callOperator()}>
            <Headset size={18} /> {t.tickets.callOperator}
          </button>
        )}
      </div>
      {confirmClose && (
        <Confirm
          title={t.tickets.closeTitle}
          text={t.tickets.closeText}
          confirmLabel={t.tickets.close}
          onClose={() => setConfirmClose(false)}
          onConfirm={() => void post(`/api/support/tickets/${ticket.id}/close`).catch(toastError)}
        />
      )}
    </div>
  );
}

/** Admin panel → Поддержка: all tickets, those waiting for an operator first; answer as the operator. */
export function AdminSupport() {
  const tickets = useSupport((s) => s.adminTickets);
  const open = useSupport((s) => s.adminOpen);
  const [filter, setFilter] = useState<'active' | 'closed'>('active');
  const [openId, setOpenId] = useState<number | null>(null);
  const [profileId, setProfileId] = useState<number | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null);

  useEffect(() => {
    useSupport.setState({ adminTickets: null });
    get<{ tickets: TicketDTO[]; badge: number }>(`/api/admin/support/tickets?status=${filter}`)
      .then((r) => useSupport.setState({ adminTickets: r.tickets }))
      .catch(toastError);
  }, [filter]);

  // a ticket deleted elsewhere (or here) closes
  useEffect(() => {
    if (openId && tickets && !tickets.some((x) => x.id === openId) && !open) setOpenId(null);
  }, [openId, tickets, open]);

  const remove = async (id: number) => {
    try {
      await del(`/api/admin/support/tickets/${id}`);
      setOpenId(null);
      toast(t.tickets.deleted);
    } catch (e) {
      toastError(e);
    }
  };

  const dialogs = (
    <>
      {profileId && (
        <Suspense fallback={null}>
          <AdminUserModal userId={profileId} onClose={() => setProfileId(null)} />
        </Suspense>
      )}
      {confirmDelete && (
        <Confirm
          title={t.tickets.deleteTitle}
          text={t.tickets.deleteText}
          confirmLabel={t.common.delete}
          danger
          onClose={() => setConfirmDelete(null)}
          onConfirm={() => void remove(confirmDelete)}
        />
      )}
    </>
  );

  useEffect(() => {
    if (!openId) return;
    get<TicketDetailDTO>(`/api/admin/support/tickets/${openId}`)
      .then((tk) => {
        const st = useSupport.getState();
        useSupport.setState({
          adminOpen: tk,
          adminTickets: st.adminTickets?.map((x) => (x.id === tk.id ? { ...x, unread: 0 } : x)) ?? null,
        });
        refreshSupportBadge();
      })
      .catch(toastError);
    return () => useSupport.setState({ adminOpen: null });
  }, [openId]);

  if (openId) {
    if (!open || open.id !== openId) return <Spinner />;
    return (
      <div className="ticket-view admin">
        <div className="ticket-head">
          <button className="btn text small" onClick={() => setOpenId(null)}>
            ← {t.tickets.backToList}
          </button>
          <div className="row gap">
            {open.status !== 'closed' && (
              <button className="btn text small" onClick={() => void post(`/api/admin/support/tickets/${open.id}/close`).catch(toastError)}>
                {t.tickets.close}
              </button>
            )}
            <button className="icon-btn danger" onClick={() => setConfirmDelete(open.id)} title={t.common.delete} aria-label={t.common.delete}>
              <Trash2 size={18} />
            </button>
          </div>
        </div>
        <div className="ticket-head clickable" onClick={() => open.user && setProfileId(open.user.id)} title={t.tickets.openProfile}>
          {open.user && <Avatar id={open.user.id} name={fullName(open.user)} fileId={open.user.avatarFileId} size={40} />}
          <div className="ticket-head-text">
            <b>
              №{open.id} · {open.subject}
            </b>
            <small className="muted-text">
              {open.user && (
                <>
                  <UserName user={open.user} /> (@{open.user.username}) ·{' '}
                </>
              )}
              {t.tickets.types[open.type]} · <StatusBadge status={open.status} />
            </small>
          </div>
        </div>
        <Thread ticket={open} asOperator />
        <ReplyBox onSend={async (text) => void (await post(`/api/admin/support/tickets/${open.id}/messages`, { text }))} />
        <small className="muted-text ticket-operator">{t.tickets.operatorHint}</small>
        {dialogs}
      </div>
    );
  }

  return (
    <div className="admin-support">
      <div className="pill-row">
        {(['active', 'closed'] as const).map((f) => (
          <button key={f} className={`pill${filter === f ? ' on' : ''}`} onClick={() => setFilter(f)}>
            {f === 'active' ? t.tickets.filterActive : t.tickets.filterClosed}
          </button>
        ))}
      </div>
      {!tickets ? (
        <Spinner />
      ) : !tickets.length ? (
        <p className="muted-text">{t.tickets.empty}</p>
      ) : (
        <div className="ticket-list">
          {tickets.map((x) => (
            <TicketItem key={x.id} ticket={x} showUser onOpen={() => setOpenId(x.id)} />
          ))}
        </div>
      )}
      {dialogs}
    </div>
  );
}
