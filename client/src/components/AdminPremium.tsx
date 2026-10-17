import type { PremiumPromoDTO } from '@timba/shared';
import { Copy, RefreshCw, Ticket, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { del, get, post } from '../lib/api';
import { copyText } from '../lib/clipboard';
import { toast, toastError } from '../store';
import { Confirm, Spinner } from './ui';
import { t } from '../strings';

const digits = (v: string, n = 7) => v.replace(/\D/g, '').slice(0, n);
const date = (ts: number) => new Date(ts).toLocaleDateString(t.locale, { day: 'numeric', month: 'short', year: 'numeric' });
/** the end of a "YYYY-MM-DD" day in local time */
const dayEnd = (v: string) => {
  const [y, m, d] = v.split('-').map(Number);
  return new Date(y!, m! - 1, d!, 23, 59, 59).getTime();
};

/** Admin panel → Премиум: promo codes for TimbaGram Premium on any term or forever. */
export default function AdminPremium() {
  const [promos, setPromos] = useState<PremiumPromoDTO[] | null>(null);
  const [code, setCode] = useState('');
  const [days, setDays] = useState<string>('30');
  const [uses, setUses] = useState('');
  const [till, setTill] = useState('');
  const [busy, setBusy] = useState(false);
  const [remove, setRemove] = useState<PremiumPromoDTO | null>(null);

  const load = () => get<PremiumPromoDTO[]>('/api/admin/promos').then(setPromos).catch(toastError);
  useEffect(() => {
    void load();
  }, []);

  const forever = days === '∞';

  async function create() {
    setBusy(true);
    try {
      const p = await post<PremiumPromoDTO>('/api/admin/promos', {
        code: code.trim() || undefined,
        days: forever ? null : Number(days),
        maxUses: uses ? Number(uses) : null,
        expiresAt: till ? dayEnd(till) : null,
      });
      await copyText(p.code);
      toast(t.premium.promoCreated(p.code));
      setCode('');
      setUses('');
      setTill('');
      void load();
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  }

  async function copy(c: string) {
    toast((await copyText(c)) ? t.common.copied : t.common.copyFailed);
  }

  return (
    <div className="admin-stats">
      <div className="admin-toolbar">
        <div className="settings-caption">{t.premium.promosTitle}</div>
        <button className="icon-btn" onClick={() => void load()} title={t.admin.refresh}>
          <RefreshCw size={18} />
        </button>
      </div>
      <div className="admin-card">
        <p className="muted-text">{t.premium.promosHint}</p>
        <div className="promo-form">
          <input
            placeholder={t.premium.promoCode}
            value={code}
            maxLength={32}
            spellCheck={false}
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/\s/g, ''))}
          />
          <div className="promo-days">
            <span className="muted-text">{t.premium.promoDays}</span>
            {['7', '30', '90', '365', '∞'].map((d) => (
              <button key={d} className={`pill${days === d ? ' on' : ''}`} onClick={() => setDays(d)}>
                {d === '∞' ? t.premium.promoForever : d}
              </button>
            ))}
            <input
              placeholder={t.premium.promoCustomDays}
              inputMode="numeric"
              value={forever ? '' : days}
              onChange={(e) => setDays(digits(e.target.value, 4))}
            />
          </div>
          <input placeholder={t.premium.promoUses} inputMode="numeric" value={uses} onChange={(e) => setUses(digits(e.target.value))} />
          <label className="promo-date">
            {t.premium.promoValidTill}
            <input type="date" value={till} onChange={(e) => setTill(e.target.value)} />
          </label>
          <button className="btn small primary" disabled={busy || (!forever && !Number(days))} onClick={() => void create()}>
            <Ticket size={14} /> {t.premium.promoCreate}
          </button>
        </div>
        {!promos ? (
          <Spinner />
        ) : (
          <>
            {!promos.length && <div className="list-hint">{t.premium.promosNone}</div>}
            {promos.map((p) => {
              const expired = !!p.expiresAt && p.expiresAt <= Date.now();
              const usedUp = p.maxUses !== null && p.uses >= p.maxUses;
              return (
                <div key={p.id} className={`admin-row${expired || usedUp ? ' banned' : ''}`}>
                  <Ticket size={20} className="accent" />
                  <div className="admin-row-body">
                    <b>{p.code}</b>
                    <small>
                      {t.premium.promoDuration(p.days)} · {t.premium.promoUsed(p.uses, p.maxUses)}
                      {p.expiresAt && ` · ${expired ? t.premium.promoExpired : t.premium.promoExpires(date(p.expiresAt))}`}
                    </small>
                  </div>
                  <button className="icon-btn" onClick={() => void copy(p.code)} title={t.premium.promoCopy}>
                    <Copy size={18} />
                  </button>
                  <button className="icon-btn danger" onClick={() => setRemove(p)} title={t.common.delete}>
                    <Trash2 size={18} />
                  </button>
                </div>
              );
            })}
          </>
        )}
      </div>
      {remove && (
        <Confirm
          title={t.premium.promoDelete(remove.code)}
          confirmLabel={t.common.delete}
          danger
          onClose={() => setRemove(null)}
          onConfirm={() =>
            del(`/api/admin/promos/${remove.id}`)
              .then(() => void load())
              .catch(toastError)
          }
        />
      )}
    </div>
  );
}
