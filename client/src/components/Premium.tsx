import { useNavigate } from 'react-router-dom';
import { Modal } from './ui';
import { BANK_TOPUP_PHONE, PREMIUM_SHOP, PREMIUM_UPLOAD_FACTOR, PREMIUM_WEEKLY_BONUS, isPremiumForever } from '@timba/shared';
import { Bookmark, X, ChevronLeft, ChevronRight, Users, Check, CloudUpload, Coins, CreditCard, Gamepad2, Gift, Smile, Sparkles, Ticket } from 'lucide-react';
import { useEffect, useState } from 'react';
import { post } from '../lib/api';
import { copyText } from '../lib/clipboard';
import { refreshMe, setBankBalance, toast, toastError, ui, useIsPremium, useStore } from '../store';
import { t } from '../strings';

/** The four-pointed star of TimbaGram Premium, one flat colour like everything else of the premium screens. */
const STAR_PATH =
  'M11 2.2c.35-1 1.65-1 2 0l1.55 4.5a4 4 0 0 0 2.45 2.45l4.5 1.55c1 .35 1 1.65 0 2l-4.5 1.55a4 4 0 0 0-2.45 2.45L13 21.8c-.35 1-1.65 1-2 0l-1.55-4.5A4 4 0 0 0 7 14.85L2.5 13.3c-1-.35-1-1.65 0-2L7 9.75A4 4 0 0 0 9.45 7.3Z';
export const PREMIUM_COLOR = '#6f5bd6';

export function PremiumStar({ size = 18, className }: { size?: number | string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} className={className} aria-hidden="true">
      <path fill={PREMIUM_COLOR} d={STAR_PATH} />
    </svg>
  );
}

/** The badges next to names are a little bigger than the letters they stand by, like in Telegram. */
const BADGE_SCALE = 1.1;
const scaled = (size: number | string) => {
  if (typeof size === 'number') return size * BADGE_SCALE;
  const m = /^([\d.]+)(\D*)$/.exec(size);
  return m ? `${+(Number(m[1]) * BADGE_SCALE).toFixed(3)}${m[2]}` : size;
};

/**
 * The badge after a name: the same white star on a rounded violet square as the Premium row in the settings,
 * so it reads as one icon everywhere. Nothing for everybody else.
 */
export function PremiumBadge({ user, size = 16 }: { user: { premium?: boolean } | null | undefined; size?: number | string }) {
  if (!user?.premium) return null;
  const px = scaled(size);
  return (
    <span className="premium-badge" title={t.premium.title}>
      <svg viewBox="0 0 24 24" width={px} height={px} aria-hidden="true">
        <rect width="24" height="24" rx="7" fill={PREMIUM_COLOR} />
        <path fill="#fff" d={STAR_PATH} transform="translate(12 12) scale(0.64) translate(-12 -12)" />
      </svg>
    </span>
  );
}

/** "28 октября 2026 г" (without the dot: the sentence adds its own) */
const until = (ts: number) =>
  new Date(ts).toLocaleDateString(t.locale, { day: 'numeric', month: 'long', year: 'numeric' }).replace(/\.$/, '');

/** "до 28 октября 2026 г" or "бессрочно" */
export const premiumUntilText = (ts: number) => (isPremiumForever(ts) ? t.premium.forever : t.common.until(until(ts)));

/** Settings → TimbaGram Premium: the star, what it gives, pay and ask the admin to check. */
export function PremiumScreen() {
  const me = useStore((s) => s.me)!;
  const status = useStore((s) => s.status);
  const premium = useIsPremium();
  const navigate = useNavigate();
  const [detail, setDetail] = useState<number | null>(null);
  const [method, setMethod] = useState<'coins' | 'rub'>('coins');
  const [paid, setPaid] = useState(false);
  const [busy, setBusy] = useState(false);
  const price = status?.premiumPrice ?? 399;
  const payUrl = status?.premiumUrl ?? '';
  const baseMb = status?.maxUploadMb ?? 100;

  useEffect(() => {
    // the admin may have decided on the check since the page was loaded
    void refreshMe();
  }, []);

  async function copyPhone() {
    setPaid(true);
    toast((await copyText(`+${BANK_TOPUP_PHONE}`)) ? t.common.copied : t.common.copyFailed);
  }

  async function check() {
    setBusy(true);
    try {
      await post('/api/premium/check');
      toast(t.premium.checkSent);
      await refreshMe();
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  }

  const features = [
    { icon: <Sparkles size={20} />, color: '#49bba8', title: t.enhance.ai, text: t.enhance.aiHint + t.enhance.summaryHint, fresh: true, onClick: undefined },
    { icon: <Bookmark size={20} />, color: '#b358db', title: t.enhance.tags, text: t.enhance.savedHint, fresh: true, onClick: undefined },
    {
      icon: <Gamepad2 size={20} />,
      color: '#6f5bd6',
      title: t.premium.featGames,
      text: t.premium.featGamesText + t.enhance.casinoHint,
      onClick: premium ? () => ui.setSidebar('games') : undefined,
    },
    {
      icon: <PremiumStar size={20} className="on-white" />,
      color: '#d6477e',
      title: t.premium.featBadge,
      text: t.premium.featBadgeText,
    },
    {
      icon: <Smile size={20} />,
      color: '#3b82ee',
      title: t.premium.featStickers,
      text: t.premium.featStickersText,
      onClick: premium ? () => ui.setSidebar('stickers') : undefined,
    },
    {
      icon: <CloudUpload size={20} />,
      color: '#f5a524',
      title: t.premium.featUpload,
      text: t.premium.featUploadText(baseMb * PREMIUM_UPLOAD_FACTOR, baseMb),
    },
    {
      icon: <Coins size={20} />,
      color: '#2faa6d',
      title: t.premium.featBonus,
      text: t.premium.featBonusText(PREMIUM_WEEKLY_BONUS),
      onClick: premium ? () => ui.setSidebar('pupsobank') : undefined,
    },
    { icon: <Users size={20} />, color: '#477fe5', title: t.enhance.accounts, text: t.enhance.accountsHint, fresh: false, onClick: undefined },
  ];

  return (
    <div className="form-pad premium-screen">
      <div className="prem-hero tg-prem-hero">
        <div className="prem-sparkles" aria-hidden="true">{Array.from({ length: 28 }, (_, i) => <i key={i} style={{ left: `${(i*37)%100}%`, top: `${(i*23)%90}%`, animationDelay: `${i*.13}s`, fontSize: 10+(i%4)*7 }}>✦</i>)}</div>
        <svg className="tg-prem-star" viewBox="0 0 120 120" width="140" height="140" aria-hidden="true"><defs><linearGradient id="prem-gradient" x2="1" y2="1"><stop stopColor="#628aff" /><stop offset=".5" stopColor="#a06aff" /><stop offset="1" stopColor="#ea8be2" /></linearGradient></defs><path fill="url(#prem-gradient)" d="M60 9c5 0 13 27 18 31s33 4 35 10-20 23-22 29 7 32 2 36-27-14-33-14-28 18-33 14 4-30 2-36S5 56 7 50s30-6 35-10S55 9 60 9Z" /></svg>
      </div>
      <h2 className="prem-title">{t.premium.title}</h2>
      <p className="prem-sub muted-text">
        {premium && me.premiumUntil
          ? isPremiumForever(me.premiumUntil)
            ? t.premium.activeForever
            : t.premium.activeUntil(until(me.premiumUntil))
          : t.enhance.premiumIntro}
      </p>

      {premium && <BonusButton />}

      {!(premium && isPremiumForever(me.premiumUntil)) && <div className="prem-plans">
        <label className="prem-plan"><input type="radio" name="premium-method" checked={method === 'coins'} onChange={() => setMethod('coins')} /><span><b>{t.enhance.coinsPlans}</b><small>{PREMIUM_SHOP.map(p => t.enhance.coinPlan(p.days, p.price)).join(' / ')}</small></span></label>
        <label className="prem-plan"><input type="radio" name="premium-method" checked={method === 'rub'} onChange={() => setMethod('rub')} /><span><b>{t.enhance.rubPlan(price)}</b><small>{t.premium.checkHint}</small></span></label>
      </div>}
      <div className="prem-section-label">{t.enhance.benefits}</div>
      <div className="prem-features">
        {features.map((f, index) => (
          <button key={f.title} className="prem-feature" onClick={() => setDetail(index)}>
            <span className="prem-feature-icon" style={{ background: f.color }}>
              {f.icon}
            </span>
            <span className="prem-feature-body">
              <b>{f.title}{f.fresh && <em className="prem-new">{t.enhance.new}</em>}</b>
              <small>{f.text}</small>
            </span>
            <ChevronRight size={19} className="muted-text" />
          </button>
        ))}
      </div>

      {!(premium && isPremiumForever(me.premiumUntil)) && (
        <div className="prem-pay">
          {method === 'coins' ? <button className="btn block prem-pay-btn" onClick={() => { ui.setSidebar('chats'); navigate('/u/PremiumBot?start=buy'); }}><Sparkles size={18} />{t.enhance.chooseInBot}</button> : <>
          {payUrl ? (
            <a className="btn block prem-pay-btn" href={payUrl} target="_blank" rel="noopener noreferrer" onClick={() => setPaid(true)}>
              <CreditCard size={18} /> {premium ? t.premium.extend(price) : t.premium.pay(price)}
            </a>
          ) : (
            <>
              <button className="btn block prem-pay-btn" onClick={() => void copyPhone()}>
                <Sparkles size={18} /> {premium ? t.premium.extend(price) : t.premium.pay(price)}
              </button>
              <p className="muted-text prem-hint">{t.premium.phoneHint(price)}</p>
              <button className="topup-phone" onClick={() => void copyPhone()}>
                +{BANK_TOPUP_PHONE}
              </button>
            </>
          )}
          {me.premiumPending ? (
            <div className="prem-pending">{t.premium.pending}</div>
          ) : (
            <button className={`btn block${paid ? ' primary' : ''}`} disabled={busy} onClick={() => void check()}>
              {t.premium.check}
            </button>
          )}
          <p className="muted-text prem-hint">{t.premium.checkHint}</p>
          </>}
        </div>
      )}
      <PromoBox />
      {detail !== null && <Modal onClose={() => setDetail(null)} className="premium-detail">
        <div className="prem-detail-art" style={{ '--feature-color': features[detail]!.color } as React.CSSProperties}>
          <button className="prem-detail-close" aria-label={t.common.close} onClick={() => setDetail(null)}><X size={22} /></button>
          <div className="prem-demo-phone"><div className="prem-demo-head">{t.premium.title}</div><div className="prem-demo-chat"><span>{t.enhance.demoText}</span></div>
          {detail === 0 ? <div className="prem-demo-editor"><b>✦ {t.enhance.ai}</b><div className="ai-tabs"><span>{t.enhance.fix}</span><span className="active">{t.enhance.style}</span><span>{t.enhance.translate}</span></div><div className="ai-styles"><span>💼 {t.enhance.business}</span><span>☀️ {t.enhance.friendly}</span></div><p className="prem-demo-typing">{t.enhance.demoRewrite}</p><div className="prem-demo-apply">{t.enhance.apply}</div></div>
          : detail === 1 ? <div className="prem-demo-editor"><b>{t.enhance.tags}</b><div className="saved-tags"><span>📌 {t.enhance.demoTag1}</span><span>✈️ {t.enhance.demoTag2}</span></div><p>{t.enhance.note}</p><div className="prem-demo-apply">{t.common.save}</div></div>
          : <div className="prem-demo-icon">{features[detail]!.icon}</div>}</div>
        </div>
        <h2>{features[detail]!.title}</h2><p className="muted-text center">{features[detail]!.text}</p>
        <div className="prem-carousel"><button className="icon-btn" aria-label={t.common.back} onClick={() => setDetail((detail+features.length-1)%features.length)}><ChevronLeft /></button><div className="prem-dots">{features.map((f,i) => <button aria-label={f.title} aria-current={i === detail} key={i} className={i === detail ? 'active' : ''} onClick={() => setDetail(i)} />)}</div><button className="icon-btn" aria-label={t.enhance.more} onClick={() => setDetail((detail+1)%features.length)}><ChevronRight /></button></div>
        <button className="btn primary block" onClick={() => { setDetail(null); if (premium) features[detail]?.onClick?.(); }}>{premium ? t.common.done : t.enhance.subscribe}</button>
      </Modal>}

    </div>
  );
}

const WEEK = 7 * 86400_000;

/** "6 д 23 ч" / "5 ч 12 мин" / "3 мин" until a moment */
function leftText(ms: number) {
  const m = Math.max(1, Math.ceil(ms / 60_000));
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  return d ? t.premium.bonusLeftDays(d, h) : h ? t.premium.bonusLeftHours(h, m % 60) : t.premium.bonusLeftMinutes(m);
}

/**
 * The weekly bonus of Премиум: a shining golden button while the ТК wait (coins float around it),
 * a burst of coins when it is pressed, then a countdown and the week filling up to the next one.
 */
function BonusButton() {
  const at = useStore((s) => s.me?.premiumBonusAt ?? null);
  const [nowMs, setNow] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  const [burst, setBurst] = useState(0);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  if (at === null) return null;
  const ready = at <= nowMs;

  async function claim() {
    setBusy(true);
    try {
      const r = await post<{ amount: number; balance: number; nextAt: number }>('/api/premium/bonus');
      setBurst((b) => b + 1);
      setBankBalance(r.balance);
      toast(t.premium.bonusTaken(r.amount));
      useStore.setState((s) => (s.me ? { me: { ...s.me, premiumBonusAt: r.nextAt } } : {}));
    } catch (e) {
      toastError(e);
      await refreshMe();
    } finally {
      setBusy(false);
    }
  }

  const progress = ready ? 1 : Math.min(1, Math.max(0, 1 - (at - nowMs) / WEEK));
  return (
    <div className={`prem-bonus${ready ? ' ready' : ''}`}>
      {ready &&
        Array.from({ length: 8 }, (_, i) => (
          <i key={i} className="prem-bonus-float" style={{ '--x': `${8 + i * 12}%`, '--d': `${(i % 4) * 0.7}s` } as React.CSSProperties}>
            🪙
          </i>
        ))}
      {burst > 0 && (
        <div key={burst} className="prem-bonus-burst" aria-hidden="true">
          {Array.from({ length: 18 }, (_, i) => (
            <i key={i} style={{ '--a': `${(360 / 18) * i}deg`, '--r': `${70 + (i % 3) * 30}px` } as React.CSSProperties}>
              🪙
            </i>
          ))}
        </div>
      )}
      <button className="prem-bonus-btn" disabled={!ready || busy} onClick={() => void claim()}>
        <span className="prem-bonus-gift">
          <Gift size={30} />
        </span>
        <span className="prem-bonus-text">
          <b>{ready ? t.premium.bonusTake(PREMIUM_WEEKLY_BONUS) : t.premium.bonusTakenTitle}</b>
          <small>{ready ? t.premium.bonusHint : t.premium.bonusNext(leftText(at - nowMs))}</small>
        </span>
      </button>
      {!ready && (
        <div className="prem-bonus-bar">
          <span style={{ width: `${progress * 100}%` }} />
        </div>
      )}
    </div>
  );
}

/** "Есть промокод?" under the payment: a code from the admin turns premium on without paying. */
function PromoBox() {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);

  async function redeem() {
    setBusy(true);
    try {
      const r = await post<{ premiumUntil: number }>('/api/premium/redeem', { code });
      toast(t.premium.promoDone(premiumUntilText(r.premiumUntil)));
      setCode('');
      setOpen(false);
      await refreshMe();
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <button className="btn text block prem-promo-open" onClick={() => setOpen(true)}>
        <Ticket size={16} /> {t.premium.promoRow}
      </button>
    );
  }
  return (
    <form
      className="prem-promo"
      onSubmit={(e) => {
        e.preventDefault();
        if (code.trim()) void redeem();
      }}
    >
      <input
        autoFocus
        value={code}
        placeholder={t.premium.promoPlaceholder}
        maxLength={64}
        autoCapitalize="characters"
        spellCheck={false}
        onChange={(e) => setCode(e.target.value.toUpperCase())}
      />
      <button className="btn primary" disabled={busy || !code.trim()}>
        {t.premium.promoApply}
      </button>
    </form>
  );
}
