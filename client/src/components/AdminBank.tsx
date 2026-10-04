import type { AdminBankAccount, AdminBankOp, AdminBankOverview, BankSettings, TopupDTO } from '@timba/shared';
import { Coins, Infinity as InfinityIcon, RefreshCw, Search, Snowflake, Ticket, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { get, patch, post, put } from '../lib/api';
import { dayLabel, fullName, timeHM } from '../lib/format';
import { refreshSupportBadge } from '../lib/support';
import { toast, toastError } from '../store';
import { Avatar, Confirm, Modal, Spinner, Toggle } from './ui';
import { t } from '../strings';
import { UserName } from './UserName';

const digits = (v: string) => v.replace(/\D/g, '').slice(0, 9);
const when = (ts: number) => `${dayLabel(ts)}, ${timeHM(ts)}`;

/** PupsoBank in the admin panel: cash, prices, every account, promo codes, the journal. */
export default function AdminBank() {
  const [data, setData] = useState<AdminBankOverview | null>(null);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<number | null>(null);
  const [removePromo, setRemovePromo] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [tcoins, setTcoins] = useState('');
  const [uses, setUses] = useState('');

  const load = () => get<AdminBankOverview>('/api/admin/bank').then(setData).catch(toastError);
  useEffect(() => {
    void load();
  }, []);

  async function createPromo() {
    try {
      await post('/api/admin/bank/promos', { code, tcoins: Number(tcoins), maxUses: uses ? Number(uses) : null });
      toast(t.admin.bankPromoCreated);
      setCode('');
      setTcoins('');
      setUses('');
      void load();
    } catch (e) {
      toastError(e);
    }
  }

  async function setPromoActive(c: string, active: boolean) {
    try {
      await patch(`/api/admin/bank/promos/${encodeURIComponent(c)}`, { active });
      void load();
    } catch (e) {
      toastError(e);
    }
  }

  if (!data) return <Spinner />;
  const query = q.trim().toLowerCase().replace(/^@/, '');
  const accounts = query
    ? data.accounts.filter((a) => `${fullName(a.user)} ${a.user.username}`.toLowerCase().includes(query))
    : data.accounts;

  return (
    <div className="admin-stats">
      <div className="admin-toolbar">
        <div className="settings-caption">{t.admin.tabBank}</div>
        <button className="icon-btn" onClick={() => void load()} title={t.admin.refresh}>
          <RefreshCw size={18} />
        </button>
      </div>
      <div className="stat-grid">
        <div className="stat-card">
          <b>{t.bank.coins(data.totalBalance)}</b>
          <span>{t.admin.bankTotal}</span>
        </div>
        <div className="stat-card">
          <b>{data.accountCount}</b>
          <span>{t.admin.bankAccounts}</span>
        </div>
        <div className="stat-card">
          <b>{data.opsToday}</b>
          <span>{t.admin.bankOpsToday}</span>
        </div>
      </div>

      <TopupsCard onChanged={() => void load()} />

      <SettingsCard settings={data.settings} onSaved={() => void load()} />

      <div className="admin-card">
        <div className="settings-caption">{t.admin.bankAccounts}</div>
        <div className="search-box inline">
          <Search size={18} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t.admin.bankSearch} />
        </div>
        {accounts.map((a) => (
          <button key={a.user.id} className={`admin-row clickable${a.banned ? ' banned' : ''}`} onClick={() => setOpen(a.user.id)}>
            <Avatar id={a.user.id} name={fullName(a.user)} fileId={a.user.avatarFileId} size={38} />
            <div className="admin-row-body">
              <b><UserName user={a.user} /></b>
              <small>
                @{a.user.username}
                {a.banned ? ` · ${t.admin.bankFrozen}` : ''}
              </small>
            </div>
            <span className="bank-amount">{t.bank.coins(a.balance)}</span>
          </button>
        ))}
      </div>

      <div className="admin-card">
        <div className="settings-caption">{t.admin.bankPromos}</div>
        <div className="promo-form">
          <input placeholder={t.admin.bankPromoCode} value={code} maxLength={64} onChange={(e) => setCode(e.target.value.toUpperCase())} />
          <input placeholder={t.admin.bankPromoTk} inputMode="numeric" value={tcoins} onChange={(e) => setTcoins(digits(e.target.value))} />
          <input placeholder={t.admin.bankPromoUses} inputMode="numeric" value={uses} onChange={(e) => setUses(digits(e.target.value))} />
          <button className="btn small" disabled={!code.trim() || !Number(tcoins)} onClick={() => void createPromo()}>
            <Ticket size={14} /> {t.admin.bankPromoCreate}
          </button>
        </div>
        {!data.promos.length && <div className="list-hint">{t.admin.bankNoPromos}</div>}
        {data.promos.map((p) => (
          <div key={p.code} className={`admin-row${p.active ? '' : ' banned'}`}>
            <Ticket size={20} className="accent" />
            <div className="admin-row-body">
              <b>{p.code}</b>
              <small>
                {t.bank.coins(p.tcoins)} · {t.admin.bankPromoUsed(p.used, p.maxUses)}
              </small>
            </div>
            <Toggle checked={p.active} onChange={(v) => void setPromoActive(p.code, v)} />
            <button className="icon-btn danger" onClick={() => setRemovePromo(p.code)} title={t.common.delete}>
              <Trash2 size={18} />
            </button>
          </div>
        ))}
      </div>

      <div className="admin-card">
        <div className="settings-caption">{t.admin.bankJournal}</div>
        <OpsList userId={null} />
      </div>

      {open && <BankAccountModal userId={open} onClose={() => setOpen(null)} onChanged={() => void load()} />}
      {removePromo && (
        <Confirm
          title={`${t.common.delete} ${removePromo}?`}
          confirmLabel={t.common.delete}
          danger
          onClose={() => setRemovePromo(null)}
          onConfirm={() =>
            post(`/api/admin/bank/promos/${encodeURIComponent(removePromo)}/delete`)
              .then(() => void load())
              .catch(toastError)
          }
        />
      )}
    </div>
  );
}

function TopupsCard({ onChanged }: { onChanged: () => void }) {
  const [list, setList] = useState<TopupDTO[] | null>(null);
  const load = () => get<TopupDTO[]>('/api/admin/bank/topups').then(setList).catch(toastError);
  useEffect(() => {
    void load();
  }, []);
  if (!list?.length) return null;
  const decide = async (id: number, action: 'approve' | 'reject') => {
    try {
      await post(`/api/admin/bank/topups/${id}/${action}`);
      void load();
      onChanged();
      refreshSupportBadge();
    } catch (e) {
      toastError(e);
    }
  };
  return (
    <div className="admin-card">
      <div className="settings-caption">{t.admin.bankTopups}</div>
      {list.map((x) => (
        <div key={x.id} className="admin-row">
          {x.user && <Avatar id={x.user.id} name={fullName(x.user)} fileId={x.user.avatarFileId} size={38} />}
          <div className="admin-row-body">
            <b>
              {x.user ? `@${x.user.username}` : '—'}
              {x.kind === 'premium' && <span className="admin-badge premium">⭐ {t.premium.checkKind}</span>}
            </b>
            <small>{when(x.createdAt)}</small>
          </div>
          <span className="bank-amount">{x.amount} ₽</span>
          <button className="btn small primary" onClick={() => void decide(x.id, 'approve')}>
            {t.bank.topupApprove}
          </button>
          <button className="btn small danger-outline" onClick={() => void decide(x.id, 'reject')}>
            {t.bank.topupReject}
          </button>
        </div>
      ))}
    </div>
  );
}

function SettingsCard({ settings, onSaved }: { settings: BankSettings; onSaved: () => void }) {
  const [v, setV] = useState({
    startBalance: String(settings.startBalance),
    jokePrice: String(settings.jokePrice),
    aiPrice: String(settings.aiPrice),
    botPrice: String(settings.botPrice),
  });
  const changed =
    Number(v.startBalance) !== settings.startBalance ||
    Number(v.jokePrice) !== settings.jokePrice ||
    Number(v.aiPrice) !== settings.aiPrice ||
    Number(v.botPrice) !== settings.botPrice;
  const fields: [keyof typeof v, string][] = [
    ['startBalance', t.admin.bankStart],
    ['jokePrice', t.admin.bankJokePrice],
    ['aiPrice', t.admin.bankAiPrice],
    ['botPrice', t.bots.adminPrice],
  ];
  return (
    <div className="admin-card">
      <div className="settings-caption">{t.admin.bankSettings}</div>
      <div className="bank-settings">
        {fields.map(([key, label]) => (
          <label key={key} className="field">
            <span>{label}</span>
            <input inputMode="numeric" value={v[key]} onChange={(e) => setV({ ...v, [key]: digits(e.target.value) })} />
          </label>
        ))}
      </div>
      <button
        className="btn small"
        disabled={!changed || Object.values(v).some((x) => x === '')}
        onClick={async () => {
          try {
            await put('/api/admin/bank/settings', {
              startBalance: Number(v.startBalance),
              jokePrice: Number(v.jokePrice),
              aiPrice: Number(v.aiPrice),
              botPrice: Number(v.botPrice),
            });
            toast(t.common.saved);
            onSaved();
          } catch (e) {
            toastError(e);
          }
        }}
      >
        {t.common.save}
      </button>
    </div>
  );
}

function OpsList({ userId, version = 0 }: { userId: number | null; version?: number }) {
  const [items, setItems] = useState<AdminBankOp[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const load = async (offset = 0) => {
    try {
      const r = await get<{ items: AdminBankOp[]; hasMore: boolean }>(
        `/api/admin/bank/ops?offset=${offset}${userId ? `&userId=${userId}` : ''}`,
      );
      setItems((cur) => (offset ? [...(cur ?? []), ...r.items] : r.items));
      setHasMore(r.hasMore);
    } catch (e) {
      toastError(e);
    }
  };
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, version]);
  if (!items) return <Spinner />;
  if (!items.length) return <div className="list-hint">{t.admin.bankNoOps}</div>;
  return (
    <div className="bank-history">
      {items.map((op) => (
        <div key={op.id} className="bank-op">
          {!userId && op.user ? (
            <Avatar id={op.user.id} name={fullName(op.user)} fileId={op.user.avatarFileId} size={34} />
          ) : null}
          <div className="bank-op-body">
            <b>
              {!userId && op.user ? `@${op.user.username} · ` : ''}
              {t.bank.op[op.kind]?.(op.peer) ?? op.kind}
            </b>
            <small>
              {op.message ? `«${op.message}» · ` : ''}
              {when(op.createdAt)}
            </small>
          </div>
          <span className={`bank-amount ${op.amount > 0 ? 'in' : 'out'}`}>
            {op.amount > 0 ? '+' : ''}
            {op.amount} {t.bank.tk}
          </span>
        </div>
      ))}
      {hasMore && (
        <button className="btn text small" onClick={() => void load(items.length)}>
          {t.admin.bankMore}
        </button>
      )}
    </div>
  );
}

/** One account: add, take or set the balance, freeze, operations. Also opened from the user window. */
export function BankAccountModal({ userId, onClose, onChanged }: { userId: number; onClose: () => void; onChanged?: () => void }) {
  const [acc, setAcc] = useState<AdminBankAccount | null>(null);
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [notify, setNotify] = useState(true);
  const [version, setVersion] = useState(0);

  const load = () =>
    get<AdminBankAccount>(`/api/admin/bank/accounts/${userId}`)
      .then(setAcc)
      .catch((e) => {
        toastError(e);
        onClose();
      });
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  async function apply(mode: 'add' | 'take' | 'set' | 'infinite') {
    const n = Number(amount);
    try {
      const r = await post<{ balance: number }>('/api/admin/bank/give', {
        userId,
        amount: mode === 'infinite' ? -1 : mode === 'take' ? -n : n,
        set: mode === 'set' || mode === 'infinite',
        reason,
        notify,
      });
      toast(t.admin.bankDone(r.balance));
      setAmount('');
      setReason('');
      setVersion((x) => x + 1);
      void load();
      onChanged?.();
    } catch (e) {
      toastError(e);
    }
  }

  async function freeze(banned: boolean) {
    try {
      await post(`/api/admin/bank/accounts/${userId}/ban`, { banned });
      void load();
      onChanged?.();
    } catch (e) {
      toastError(e);
    }
  }

  return (
    <Modal title={acc ? t.admin.bankAccount(acc.user.username) : t.bank.title} onClose={onClose} className="admin-user-modal">
      {!acc ? (
        <Spinner />
      ) : (
        <>
          <div className="bank-mini">
            {t.admin.bankBalanceLabel}: <b>{t.bank.coins(acc.balance)}</b>
          </div>
          <div className="field-row">
            <label className="field">
              <span>{t.admin.bankAmount}</span>
              <input inputMode="numeric" value={amount} onChange={(e) => setAmount(digits(e.target.value))} />
            </label>
            <label className="field">
              <span>{t.admin.bankReason}</span>
              <input value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} />
            </label>
          </div>
          <label className="check-row">
            <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} />
            <span>{t.admin.bankNotify}</span>
          </label>
          <div className="row gap wrap">
            <button className="btn small" disabled={!Number(amount)} onClick={() => void apply('add')}>
              <Coins size={14} /> {t.admin.bankAdd}
            </button>
            <button className="btn small danger-outline" disabled={!Number(amount)} onClick={() => void apply('take')}>
              {t.admin.bankTake}
            </button>
            <button className="btn small" disabled={amount === ''} onClick={() => void apply('set')}>
              {t.admin.bankSet}
            </button>
            <button className="btn small" disabled={acc.balance === -1} onClick={() => void apply('infinite')}>
              <InfinityIcon size={14} /> {t.admin.bankInfinite}
            </button>
          </div>
          <small className="muted-text">{t.admin.bankInfiniteHint}</small>
          <div className="settings-row">
            <div>
              <div>
                <Snowflake size={16} className="accent" /> {t.admin.bankFreeze}
              </div>
              <small className="muted-text">{t.admin.bankFreezeHint}</small>
            </div>
            <Toggle checked={acc.banned} onChange={(v) => void freeze(v)} />
          </div>
          <div className="settings-caption">{t.admin.bankOps}</div>
          <OpsList userId={userId} version={version} />
        </>
      )}
    </Modal>
  );
}
