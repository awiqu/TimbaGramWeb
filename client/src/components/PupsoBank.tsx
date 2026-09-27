import type {
  MessageDTO,
  BankAiAnswer,
  BankHistory,
  BankJoke,
  BankOperation,
  BankTransferResult,
  ChatDTO,
  SearchResult,
  UserDTO,
} from '@timba/shared';
import { BANK_MESSAGE_MAX, BANK_TOPUP_MAX, BANK_TOPUP_PHONE, BANK_TOPUP_PRESETS } from '@timba/shared';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Bot,
  Gift,
  History,
  Laugh,
  Plus,
  Search,
  Send,
  Sparkles,
  Ticket,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { get, post } from '../lib/api';
import { copyText } from '../lib/clipboard';
import { dayLabel, fullName, timeHM } from '../lib/format';
import { loadBank, openBankTransfer, setBankBalance, toast, toastError, ui, upsertChat, useStore } from '../store';
import { Avatar, Confirm, Modal, Spinner } from './ui';
import { t } from '../strings';

// ---------- home ----------

export function BankHome() {
  const bank = useStore((s) => s.bank);
  const me = useStore((s) => s.me)!;
  const [dialog, setDialog] = useState<'joke' | 'promo' | 'topup' | null>(null);
  useEffect(() => {
    void loadBank();
  }, []);
  if (!bank) return <Spinner />;
  const actions: [string, React.ReactNode, string | null, () => void][] = [
    [t.bank.transfer, <Send size={22} key="s" />, null, () => openBankTransfer()],
    // jokes look free: the price only shows up when the money runs out (like in the bot)
    [t.bank.joke, <Laugh size={22} key="j" />, null, () => setDialog('joke')],
    [t.bank.smartTim, <Bot size={22} key="a" />, null, () => ui.setSidebar('bankAi')],
    [t.bank.promo, <Ticket size={22} key="p" />, null, () => setDialog('promo')],
    [t.bank.topUp, <Plus size={22} key="t" />, null, () => setDialog('topup')],
    [t.bank.history, <History size={22} key="h" />, null, () => ui.setSidebar('bankHistory')],
  ];
  return (
    <div className="form-pad bank">
      <div className="bank-card">
        <div className="bank-card-top">
          <span>{t.bank.title}</span>
          <Zap size={18} />
        </div>
        <small>{t.bank.balance}</small>
        <div className="bank-balance">
          {bank.balance} <span>{t.bank.tk}</span>
        </div>
        <small>{bank.banned ? t.bank.blocked : t.bank.account(me.username)}</small>
      </div>
      <div className="bank-actions">
        {actions.map(([label, icon, price, onClick]) => (
          <button key={label} onClick={onClick} disabled={bank.banned && label !== t.bank.history}>
            <i>{icon}</i>
            <span>{label}</span>
            {price && <small>{price}</small>}
          </button>
        ))}
      </div>
      <div className="settings-caption">{t.bank.history}</div>
      <HistoryList limit={5} />
      {dialog === 'joke' && <JokeModal onClose={() => setDialog(null)} />}
      {dialog === 'promo' && <PromoModal onClose={() => setDialog(null)} />}
      {dialog === 'topup' && <TopUpModal onClose={() => setDialog(null)} />}
    </div>
  );
}

function JokeModal({ onClose }: { onClose: () => void }) {
  const [joke, setJoke] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function buy() {
    setBusy(true);
    try {
      const r = await post<BankJoke>('/api/bank/joke');
      setJoke(r.joke);
      setBankBalance(r.balance);
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={t.bank.jokeTitle}
      onClose={onClose}
      footer={
        <>
          <button className="btn text" onClick={onClose}>
            {t.common.close}
          </button>
          <button className="btn text" disabled={busy} onClick={() => void buy()}>
            {joke ? t.bank.jokeMore : t.bank.jokeBuy}
          </button>
        </>
      }
    >
      {joke ? <p className="bank-joke">{joke}</p> : <p className="muted-text">{t.bank.jokeIntro}</p>}
    </Modal>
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
function TopUpModal({ onClose }: { onClose: () => void }) {
  const [amount, setAmount] = useState('');
  const [step, setStep] = useState<'amount' | 'pay'>('amount');
  const [busy, setBusy] = useState(false);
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

/** Under the admin's top-up check in the support chat: confirm or reject right there. */
export function TopupActions({ msg }: { msg: MessageDTO }) {
  const isAdmin = useStore((s) => !!s.me?.isAdmin);
  const [busy, setBusy] = useState(false);
  const topup = msg.topup!;
  if (topup.status !== 'pending') {
    return <div className={`topup-status ${topup.status}`}>{topup.status === 'approved' ? t.bank.topupApproved : t.bank.topupRejected}</div>;
  }
  if (!isAdmin) return null;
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
  op.kind === 'transfer_in' ? (
    <ArrowDownLeft size={20} />
  ) : op.kind === 'transfer_out' ? (
    <ArrowUpRight size={20} />
  ) : op.kind === 'joke' ? (
    <Laugh size={20} />
  ) : op.kind === 'ai' ? (
    <Bot size={20} />
  ) : op.kind === 'promo' ? (
    <Gift size={20} />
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
        .then((r) => setFound(r.users.filter((u) => u.id !== meId && !u.bot)))
        .catch(toastError);
    }, 250);
    return () => clearTimeout(timer);
  }, [q, to, meId]);

  const n = Number(amount);
  const valid = !!to && Number.isInteger(n) && n > 0;
  const tooMuch = !!bank && valid && n > bank.balance;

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
            <b>{fullName(to)}</b>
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
                  <b>{fullName(u)}</b>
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

// ---------- УмныйТим ----------

interface AiTurn {
  role: 'user' | 'assistant';
  content: string;
}

/** kept while the user walks around the settings */
let savedTurns: AiTurn[] = [];

export function BankAi() {
  const bank = useStore((s) => s.bank);
  const [turns, setTurns] = useState<AiTurn[]>(savedTurns);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  savedTurns = turns;

  useEffect(() => {
    if (!bank) void loadBank();
  }, [bank]);
  useEffect(() => end.current?.scrollIntoView({ block: 'end' }), [turns, busy]);

  async function ask() {
    const question = text.trim();
    if (!question || busy) return;
    setText('');
    setTurns((cur) => [...cur, { role: 'user', content: question }]);
    setBusy(true);
    try {
      const r = await post<BankAiAnswer>('/api/bank/ai', { question, history: turns.slice(-8) });
      useStore.setState((s) =>
        s.bank ? { bank: { ...s.bank, balance: r.balance, aiTokensUsed: r.aiTokensUsed, aiTokensPaid: r.aiTokensPaid } } : {},
      );
      setTurns((cur) => [...cur, { role: 'assistant', content: r.answer }]);
    } catch (e) {
      toastError(e);
      setTurns((cur) => cur.slice(0, -1));
      setText(question);
    } finally {
      setBusy(false);
    }
  }

  const block = bank?.aiBlock ?? 100_000;
  const left = bank ? Math.max(0, bank.aiTokensPaid - bank.aiTokensUsed) : 0;
  return (
    <div className="bank-ai">
      <div className="bank-ai-feed">
        {bank && !bank.aiAvailable && (
          <div className="bank-ai-intro">
            <Sparkles size={18} /> {t.bank.aiUnavailable}
          </div>
        )}
        {turns.map((m, i) => (
          <div key={i} className={`bank-ai-msg ${m.role}`}>
            {m.content}
          </div>
        ))}
        {busy && <div className="bank-ai-msg assistant muted-text">{t.bank.aiThinking}</div>}
        <div ref={end} />
      </div>
      <div className="bank-ai-foot">
        {bank && (
          <div className="bank-ai-meter">
            <small className="muted-text">{t.bank.aiLeft(left)}</small>
            <i style={{ width: `${Math.min(100, (left / block) * 100)}%` }} />
          </div>
        )}
        <div className="reader-compose">
          {turns.length > 0 && (
            <button className="icon-btn" title={t.bank.aiClear} onClick={() => setTurns([])}>
              <Trash2 size={18} />
            </button>
          )}
          <textarea
            rows={1}
            value={text}
            maxLength={1000}
            placeholder={t.bank.aiPlaceholder}
            disabled={!!bank && !bank.aiAvailable}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void ask();
              }
            }}
          />
          <button className="icon-btn accent" disabled={!text.trim() || busy} onClick={() => void ask()}>
            <Send size={20} />
          </button>
        </div>
      </div>
    </div>
  );
}
