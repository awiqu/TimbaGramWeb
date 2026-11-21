import type {
  BankHistory,
  BankOperation,
  BankTransferResult,
  ChatDTO,
  SearchResult,
  TopupDTO,
  UserDTO,
} from '@timba/shared';
import { BANK_MESSAGE_MAX, BANK_TOPUP_MAX, BANK_TOPUP_PHONE, BANK_TOPUP_PRESETS, hasAdminPermission } from '@timba/shared';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Bell,
  Bot,
  Coins,
  CreditCard,
  Gift,
  History,
  Laugh,
  Plus,
  Search,
  Send,
  Ticket,
  X,
  Zap,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { get, post } from '../lib/api';
import { copyText } from '../lib/clipboard';
import { dayLabel, fullName, timeHM } from '../lib/format';
import { openNotifications, useNotificationsUnread } from '../lib/notifications';
import { loadBank, setBankBalance, toast, toastError, ui, upsertChat, useStore } from '../store';
import { Avatar, Confirm, Modal, Spinner } from './ui';
import { t } from '../strings';
import { UserName } from './UserName';

// ---------- home ----------

/** Settings → ТимбаКоины: the balance like Telegram Stars, top-up, transfers, promo codes, history. */
export function BankHome() {
  const bank = useStore((s) => s.bank);
  const [dialog, setDialog] = useState<'promo' | 'topup' | null>(null);
  useEffect(() => {
    void loadBank();
  }, []);
  const unread = useNotificationsUnread('bank');
  if (!bank) return <Spinner />;
  const off = bank.banned;
  return (
    <div className="form-pad bank">
      <div className="coins-hero">
        <div className="coins-icon">
          <Coins size={44} />
        </div>
        <div className="coins-balance">{bank.balance === -1 ? '∞' : bank.balance.toLocaleString('ru-RU')}</div>
        <div className="muted-text">{off ? t.bank.blocked : t.bank.balanceCaption}</div>
      </div>
      <button className="btn primary block" disabled={off} onClick={() => setDialog('topup')}>
        <Plus size={18} /> {t.bank.topUp}
      </button>
      <p className="muted-text small">Чтобы перевести ТК, откройте чат с получателем и выберите «Перевести ТК» в меню вложений.</p>
      <div className="menu-list coins-menu">
        <button disabled={off} onClick={() => setDialog('promo')}>
          <Ticket size={22} /> {t.bank.promoTitle}
        </button>
        <button onClick={() => openNotifications('bank')}>
          <Bell size={22} /> {t.notify.title}
          {unread > 0 && <span className="badge">{unread}</span>}
        </button>
      </div>
      <div className="settings-caption">{t.bank.history}</div>
      <HistoryList limit={5} />
      <p className="muted-text coins-note">{t.bank.about}</p>
      {dialog === 'promo' && <PromoModal onClose={() => setDialog(null)} />}
      {dialog === 'topup' && <TopUpModal onClose={() => setDialog(null)} />}
    </div>
  );
}

function PromoModal({ onClose }: { onClose: () => void }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  async function activate() {
    setBusy(true);
    try {
      const r = await post<{ tcoins: number; balance: number }>('/api/bank/promo', { code });
      setBankBalance(r.balance);
      toast(t.bank.promoDone(r.tcoins));
      onClose();
      void loadBank();
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={t.bank.promoTitle}
      onClose={onClose}
      footer={
        <>
          <button className="btn text" onClick={onClose}>
            {t.common.cancel}
          </button>
          <button className="btn text" disabled={!code.trim() || busy} onClick={() => void activate()}>
            {t.bank.promoActivate}
          </button>
        </>
      }
    >
      <label className="field">
        <span>{t.bank.promoField}</span>
        <input
          autoFocus
          value={code}
          maxLength={64}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          onKeyDown={(e) => e.key === 'Enter' && code.trim() && void activate()}
        />
      </label>
    </Modal>
  );
}

/** "+7 921 482-24-02" */
const phoneLabel = (p: string) => `+${p[0]} ${p.slice(1, 4)} ${p.slice(4, 7)}-${p.slice(7, 9)}-${p.slice(9)}`;

/** Top-up: pick an amount, send that many ₽ to the phone number, ask the admin to check. */
export function TopUpModal({ onClose, initialAmount }: { onClose: () => void; initialAmount?: number }) {
  const [amount, setAmount] = useState(initialAmount ? String(Math.min(initialAmount, BANK_TOPUP_MAX)) : '');
  const [step, setStep] = useState<'amount' | 'pay'>('amount');
  const [busy, setBusy] = useState(false);
  const [paid, setPaid] = useState(false);
  const payUrl = useStore((s) => s.status?.topupUrl ?? '');
  const n = Number(amount);
  const valid = Number.isInteger(n) && n >= 1 && n <= BANK_TOPUP_MAX;

  async function check() {
    setBusy(true);
    try {
      await post('/api/bank/topup', { amount: n });
      toast(t.bank.topupSent);
      onClose();
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  }

  // the admin's payment page: "Оплатить" opens it, then "Проверить перевод"
  if (step === 'pay' && payUrl) {
    return (
      <Modal title={t.bank.topUpTitle} onClose={onClose} className="topup-modal">
        <div className="topup-pay">
          <div className="topup-sum">{n} ₽</div>
          <p className="muted-text">{t.bank.topupLinkHint}</p>
          <a
            className="btn primary block"
            href={payUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setPaid(true)}
          >
            <CreditCard size={18} /> {t.bank.topupPay}
          </a>
          <button className={`btn block${paid ? ' primary' : ''}`} disabled={busy || !paid} onClick={() => void check()}>
            {t.bank.topupCheck}
          </button>
        </div>
      </Modal>
    );
  }

  if (step === 'pay') {
    return (
      <Modal title={t.bank.topUpTitle} onClose={onClose} className="topup-modal">
        <div className="topup-pay">
          <div className="topup-sum">{n} ₽</div>
          <button
            className="topup-phone"
            onClick={async () => toast((await copyText(`+${BANK_TOPUP_PHONE}`)) ? t.common.copied : t.common.copyFailed)}
          >
            {phoneLabel(BANK_TOPUP_PHONE)}
          </button>
          <div className="topup-wait">
            <Spinner size={20} /> {t.bank.topupWaiting}
          </div>
          <button className="btn primary block" disabled={busy} onClick={() => void check()}>
            {t.bank.topupCheck}
          </button>
        </div>
      </Modal>
    );
  }
  return (
    <Modal title={t.bank.topUpTitle} onClose={onClose} className="topup-modal">
      <div className="pill-row topup-presets">
        {BANK_TOPUP_PRESETS.map((p) => (
          <button key={p} className={`pill${n === p ? ' on' : ''}`} onClick={() => setAmount(String(p))}>
            {p} ТК
          </button>
        ))}
      </div>
      <label className="field">
        <span>{t.bank.amount}</span>
        <input
          autoFocus
          inputMode="numeric"
          value={amount}
          placeholder="0"
          onChange={(e) => setAmount(e.target.value.replace(/\D/g, '').slice(0, 6))}
          onKeyDown={(e) => e.key === 'Enter' && valid && setStep('pay')}
        />
      </label>
      <button className="btn primary block" disabled={!valid} onClick={() => setStep('pay')}>
        {t.bank.topupNext}
      </button>
    </Modal>
  );
}

/** Under the admin's payment check in the support notifications: confirm or reject right there. */
export function TopupActions({ topup }: { topup: TopupDTO }) {
  const canBank = useStore((s) => hasAdminPermission(s.me, 'bank'));
  const [busy, setBusy] = useState(false);
  if (topup.status !== 'pending') {
    return <div className={`topup-status ${topup.status}`}>{topup.status === 'approved' ? t.bank.topupApproved : t.bank.topupRejected}</div>;
  }
  if (!canBank) return null;
  const decide = async (action: 'approve' | 'reject') => {
    setBusy(true);
    try {
      await post(`/api/admin/bank/topups/${topup.id}/${action}`);
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="topup-actions" onClick={(e) => e.stopPropagation()}>
      <button className="btn small primary" disabled={busy} onClick={() => void decide('approve')}>
        {t.bank.topupApprove}
      </button>
      <button className="btn small danger-outline" disabled={busy} onClick={() => void decide('reject')}>
        {t.bank.topupReject}
      </button>
    </div>
  );
}

// ---------- history ----------

const opIcon = (op: BankOperation) =>
  op.kind === 'transfer_in' || op.kind === 'payout_in' || op.kind === 'refund_in' || op.kind === 'invoice_in' ? (
    <ArrowDownLeft size={20} />
  ) : op.kind === 'transfer_out' || op.kind === 'payout_out' || op.kind === 'refund_out' || op.kind === 'invoice_pay' ? (
    <ArrowUpRight size={20} />
  ) : op.kind === 'joke' ? (
    <Laugh size={20} />
  ) : op.kind === 'ai' ? (
    <Bot size={20} />
  ) : op.kind === 'promo' || op.kind.startsWith('gift_') ? (
    <Gift size={20} />
  ) : op.kind === 'premium_bonus' || op.kind === 'rating_prize' ? (
    <Coins size={20} />
  ) : (
    <Zap size={20} />
  );

function HistoryList({ limit }: { limit?: number }) {
  const [items, setItems] = useState<BankOperation[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const balance = useStore((s) => s.bank?.balance);
  const load = async (offset = 0) => {
    try {
      const r = await get<BankHistory>(`/api/bank/history?offset=${offset}`);
      setItems((cur) => (offset ? [...(cur ?? []), ...r.items] : r.items));
      setHasMore(r.hasMore);
    } catch (e) {
      toastError(e);
    }
  };
  // a new operation changes the balance: refresh the list too
  useEffect(() => {
    void load();
  }, [balance]);
  if (!items) return <Spinner />;
  if (!items.length) return <div className="list-hint">{t.bank.historyEmpty}</div>;
  const shown = limit ? items.slice(0, limit) : items;
  return (
    <div className="bank-history">
      {shown.map((op, i) => (
        <div key={i} className="bank-op">
          <i className={op.amount > 0 ? 'in' : 'out'}>{opIcon(op)}</i>
          <div className="bank-op-body">
            <b>{t.bank.op[op.kind]?.(op.peer) ?? op.kind}</b>
            <small>
              {op.message ? `«${op.message}» · ` : ''}
              {dayLabel(op.createdAt)}, {timeHM(op.createdAt)}
            </small>
          </div>
          <span className={`bank-amount ${op.amount > 0 ? 'in' : 'out'}`}>
            {op.amount > 0 ? '+' : ''}
            {op.amount} {t.bank.tk}
          </span>
        </div>
      ))}
      {limit && items.length > limit && (
        <button className="btn text small" onClick={() => ui.setSidebar('bankHistory')}>
          {t.bank.loadMore}
        </button>
      )}
      {!limit && hasMore && (
        <button className="btn text small" onClick={() => void load(items.length)}>
          {t.bank.loadMore}
        </button>
      )}
    </div>
  );
}

export function BankHistoryView() {
  return (
    <div className="form-pad">
      <HistoryList />
    </div>
  );
}

// ---------- transfer ----------

export function BankTransfer() {
  const prefill = useStore((s) => s.bankTransferTo);
  const bank = useStore((s) => s.bank);
  const meId = useStore((s) => s.me?.id);
  const [to, setTo] = useState<UserDTO | null>(prefill);
  const [q, setQ] = useState('');
  const [found, setFound] = useState<UserDTO[] | null>(null);
  const [amount, setAmount] = useState('');
  const [message, setMessage] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!bank) void loadBank();
  }, [bank]);
  useEffect(() => {
    if (to) return;
    const query = q.trim();
    if (!query) return setFound(null);
    const timer = setTimeout(() => {
      get<SearchResult>(`/api/search?q=${encodeURIComponent(query)}`)
        .then((r) => setFound(r.users.filter((u) => u.id !== meId)))
        .catch(toastError);
    }, 250);
    return () => clearTimeout(timer);
  }, [q, to, meId]);

  const n = Number(amount);
  const valid = !!to && Number.isInteger(n) && n > 0;
  const tooMuch = !!bank && valid && bank.balance !== -1 && n > bank.balance;

  async function send() {
    if (!to) return;
    setBusy(true);
    try {
      const r = await post<BankTransferResult>('/api/bank/transfer', { userId: to.id, amount: n, message });
      setBankBalance(r.balance);
      toast(t.bank.sent(n, fullName(to)));
      useStore.setState({ bankTransferTo: null });
      ui.setSidebar('pupsobank');
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="form-pad bank">
      {bank && (
        <div className="bank-mini">
          {t.bank.balance}: <b>{t.bank.coins(bank.balance)}</b>
        </div>
      )}
      <div className="settings-caption">{t.bank.recipient}</div>
      {to ? (
        <div className="bank-recipient">
          <Avatar id={to.id} name={fullName(to)} fileId={to.avatarFileId} size={42} />
          <div className="admin-row-body">
            <b><UserName user={to} /></b>
            <small>@{to.username}</small>
          </div>
          <button className="icon-btn" onClick={() => setTo(null)} aria-label={t.bank.change}>
            <X size={18} />
          </button>
        </div>
      ) : (
        <>
          <div className="search-box inline">
            <Search size={18} />
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t.bank.searchRecipient} />
          </div>
          <div className="admin-list">
            {found?.map((u) => (
              <button key={u.id} className="admin-row clickable" onClick={() => setTo(u)}>
                <Avatar id={u.id} name={fullName(u)} fileId={u.avatarFileId} size={38} />
                <div className="admin-row-body">
                  <b><UserName user={u} /></b>
                  <small>@{u.username}</small>
                </div>
              </button>
            ))}
            {found && !found.length && <div className="list-hint">{t.common.nobodyFound}</div>}
          </div>
        </>
      )}
      {to && (
        <>
          <label className="field">
            <span>{t.bank.amount}</span>
            <input
              autoFocus
              inputMode="numeric"
              value={amount}
              onChange={(e) => setAmount(e.target.value.replace(/\D/g, '').slice(0, 9))}
              placeholder="0"
            />
          </label>
          {tooMuch && <div className="danger-text small">{t.bank.notEnough}</div>}
          <label className="field">
            <span>{t.bank.message}</span>
            <input value={message} maxLength={BANK_MESSAGE_MAX} onChange={(e) => setMessage(e.target.value)} />
          </label>
          <button className="btn primary block" disabled={!valid || tooMuch || busy} onClick={() => setConfirm(true)}>
            <Send size={16} /> {t.bank.sendButton(valid ? n : 0)}
          </button>
        </>
      )}
      {confirm && to && (
        <Confirm
          title={t.bank.confirmTitle}
          text={t.bank.confirmText(n, `${fullName(to)} (@${to.username})`)}
          confirmLabel={t.bank.transfer}
          onClose={() => setConfirm(false)}
          onConfirm={() => void send()}
        />
      )}
    </div>
  );
}
