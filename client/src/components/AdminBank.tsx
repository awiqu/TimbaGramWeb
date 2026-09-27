import type { AdminBankAccount, AdminBankOverview } from '@timba/shared';
import { Ban, Coins, RefreshCw, Search, Ticket, Trash2, UserCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { get, post } from '../lib/api';
import { fullName } from '../lib/format';
import { toast, toastError } from '../store';
import { Avatar, Confirm, Modal, Spinner } from './ui';
import { t } from '../strings';

/** PupsoBank in the admin panel: the bank's cash, every account, promo codes. */
export default function AdminBank() {
  const [data, setData] = useState<AdminBankOverview | null>(null);
  const [q, setQ] = useState('');
  const [give, setGive] = useState<AdminBankAccount | null>(null);
  const [removePromo, setRemovePromo] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [tcoins, setTcoins] = useState('');
  const [uses, setUses] = useState('');

  const load = () => get<AdminBankOverview>('/api/admin/bank').then(setData).catch(toastError);
  useEffect(() => {
    void load();
  }, []);

  async function setBanned(a: AdminBankAccount, banned: boolean) {
    try {
      await post(`/api/admin/bank/accounts/${a.accountId}/ban`, { banned });
      void load();
    } catch (e) {
      toastError(e);
    }
  }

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

  if (!data) return <Spinner />;
  const query = q.trim().toLowerCase().replace(/^@/, '');
  const accounts = query
    ? data.accounts.filter((a) => `${a.name} ${a.username} ${a.accountId}`.toLowerCase().includes(query))
    : data.accounts;
  const digits = (v: string) => v.replace(/\D/g, '').slice(0, 9);

  return (
    <div className="admin-stats">
      <div className="admin-toolbar">
        <div className="settings-caption">{data.shared ? t.admin.bankShared : t.admin.bankLocal}</div>
        <button className="icon-btn" onClick={() => void load()} title={t.admin.refresh}>
          <RefreshCw size={18} />
        </button>
      </div>
      <div className="stat-grid">
        <div className="stat-card">
          <b>{t.bank.coins(data.bankBalance)}</b>
          <span>{t.admin.bankBalance}</span>
        </div>
        <div className="stat-card">
          <b>{t.bank.coins(data.totalBalance)}</b>
          <span>{t.admin.bankTotal}</span>
        </div>
        <div className="stat-card">
          <b>{data.accounts.length}</b>
          <span>{t.admin.bankAccounts}</span>
        </div>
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
          <div key={p.code} className="admin-row">
            <Ticket size={20} className="accent" />
            <div className="admin-row-body">
              <b>{p.code}</b>
              <small>
                {t.bank.coins(p.tcoins)} · {t.admin.bankPromoUsed(p.used, p.maxUses)}
              </small>
            </div>
            <button className="icon-btn danger" onClick={() => setRemovePromo(p.code)} title={t.common.delete}>
              <Trash2 size={18} />
            </button>
          </div>
        ))}
      </div>

      <div className="admin-card">
        <div className="settings-caption">{t.admin.bankAccounts}</div>
        <div className="search-box inline">
          <Search size={18} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t.admin.bankSearch} />
        </div>
        {accounts.map((a) => (
          <div key={a.accountId} className={`admin-row${a.banned ? ' banned' : ''}`}>
            <Avatar
              id={a.user?.id ?? a.accountId}
              name={a.user ? fullName(a.user) : a.name || a.username}
              fileId={a.user?.avatarFileId}
              size={38}
            />
            <div className="admin-row-body">
              <b>{a.user ? fullName(a.user) : a.name || a.username || a.accountId}</b>
              <small>{a.user ? `@${a.user.username}` : `${t.admin.bankVk} · id${a.accountId}`}</small>
            </div>
            <span className="bank-amount">{t.bank.coins(a.balance)}</span>
            <div className="admin-actions">
              <button className="icon-btn" title={t.admin.bankGive} onClick={() => setGive(a)}>
                <Coins size={18} />
              </button>
              <button
                className={`icon-btn${a.banned ? '' : ' danger'}`}
                title={a.banned ? t.admin.bankUnblock : t.admin.bankBlock}
                onClick={() => void setBanned(a, !a.banned)}
              >
                {a.banned ? <UserCheck size={18} /> : <Ban size={18} />}
              </button>
            </div>
          </div>
        ))}
      </div>

      {give && <GiveModal account={give} onClose={() => setGive(null)} onDone={() => void load()} />}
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

function GiveModal({ account, onClose, onDone }: { account: AdminBankAccount; onClose: () => void; onDone: () => void }) {
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const n = Number(amount);
  return (
    <Modal
      title={`${t.admin.bankGive}: ${account.user ? `@${account.user.username}` : account.name || account.accountId}`}
      onClose={onClose}
      footer={
        <>
          <button className="btn text" onClick={onClose}>
            {t.common.cancel}
          </button>
          <button
            className="btn text"
            disabled={!Number.isInteger(n) || n === 0}
            onClick={async () => {
              try {
                const r = await post<{ balance: number }>('/api/admin/bank/give', { accountId: account.accountId, amount: n, reason });
                toast(t.admin.bankGiveDone(r.balance));
                onClose();
                onDone();
              } catch (e) {
                toastError(e);
              }
            }}
          >
            {t.common.save}
          </button>
        </>
      }
    >
      <p className="muted-text">
        {t.bank.balance}: {t.bank.coins(account.balance)}
      </p>
      <label className="field">
        <span>{t.admin.bankGiveAmount}</span>
        <input autoFocus inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d-]/g, '').slice(0, 10))} />
      </label>
      <label className="field">
        <span>{t.admin.bankGiveReason}</span>
        <input value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} />
      </label>
    </Modal>
  );
}
