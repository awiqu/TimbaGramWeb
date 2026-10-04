import { BANK_TOPUP_PHONE, PREMIUM_UPLOAD_FACTOR, PREMIUM_WEEKLY_BONUS, isPremiumForever } from '@timba/shared';
import { CloudUpload, Coins, CreditCard, Gamepad2, Gift, Smile, Sparkles, Ticket } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { post } from '../lib/api';
import { copyText } from '../lib/clipboard';
import { refreshMe, setBankBalance, toast, toastError, ui, useIsPremium, useStore } from '../store';
import { t } from '../strings';

/**
 * The ТимбаГрам Премиум sign: a four-pointed "Тимба-star" with a small spark, in a violet-pink-orange
 * gradient. Next to the names of premium users and, big, on the premium screen.
 */
export function PremiumStar({ size = 18, className }: { size?: number | string; className?: string }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} className={className} aria-hidden="true">
      <defs>
        <linearGradient id={`pg${id}`} x1="3" y1="2" x2="21" y2="22" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#7b5cff" />
          <stop offset="0.55" stopColor="#e056fd" />
          <stop offset="1" stopColor="#ff9a3c" />
        </linearGradient>
      </defs>
      <path
        fill={`url(#pg${id})`}
        d="M11 2.2c.35-1 1.65-1 2 0l1.55 4.5a4 4 0 0 0 2.45 2.45l4.5 1.55c1 .35 1 1.65 0 2l-4.5 1.55a4 4 0 0 0-2.45 2.45L13 21.8c-.35 1-1.65 1-2 0l-1.55-4.5A4 4 0 0 0 7 14.85L2.5 13.3c-1-.35-1-1.65 0-2L7 9.75A4 4 0 0 0 9.45 7.3Z"
      />
      <circle cx="19.6" cy="4.4" r="1.7" fill={`url(#pg${id})`} />
    </svg>
  );
}

/** The badge after a name; nothing for everybody else. */
/** The badges next to names are one and a half times bigger than the text they stand by. */
const BADGE_SCALE = 1.5;
const scaled = (size: number | string) => {
  if (typeof size === 'number') return size * BADGE_SCALE;
  const m = /^([\d.]+)(\D*)$/.exec(size);
  return m ? `${+(Number(m[1]) * BADGE_SCALE).toFixed(3)}${m[2]}` : size;
};

export function PremiumBadge({ user, size = 16 }: { user: { premium?: boolean } | null | undefined; size?: number | string }) {
  if (!user?.premium) return null;
  return (
    <span className="premium-badge" title={t.premium.title}>
      <PremiumStar size={scaled(size)} />
    </span>
  );
}

/** "28 октября 2026 г" (without the dot: the sentence adds its own) */
const until = (ts: number) =>
  new Date(ts).toLocaleDateString(t.locale, { day: 'numeric', month: 'long', year: 'numeric' }).replace(/\.$/, '');

/** "до 28 октября 2026 г" or "бессрочно" */
export const premiumUntilText = (ts: number) => (isPremiumForever(ts) ? t.premium.forever : t.common.until(until(ts)));

/** Settings → ТимбаГрам Премиум: the star, what it gives, pay and ask the admin to check. */
export function PremiumScreen() {
  const me = useStore((s) => s.me)!;
  const status = useStore((s) => s.status);
  const premium = useIsPremium();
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
    {
      icon: <Gamepad2 size={20} />,
      color: 'linear-gradient(135deg, #7b5cff, #b06bff)',
      title: t.premium.featGames,
      text: t.premium.featGamesText,
      onClick: premium ? () => ui.setSidebar('games') : undefined,
    },
    {
      icon: <PremiumStar size={20} className="on-white" />,
      color: 'linear-gradient(135deg, #e056fd, #ff5f9e)',
      title: t.premium.featBadge,
      text: t.premium.featBadgeText,
    },
    {
      icon: <Smile size={20} />,
      color: 'linear-gradient(135deg, #3d6fe0, #6ec1ff)',
      title: t.premium.featStickers,
      text: t.premium.featStickersText,
      onClick: premium ? () => ui.setSidebar('stickers') : undefined,
    },
    {
      icon: <CloudUpload size={20} />,
      color: 'linear-gradient(135deg, #ff9a3c, #ffc53d)',
      title: t.premium.featUpload,
      text: t.premium.featUploadText(baseMb * PREMIUM_UPLOAD_FACTOR, baseMb),
    },
    {
      icon: <Coins size={20} />,
      color: 'linear-gradient(135deg, #2ecc71, #1abc9c)',
      title: t.premium.featBonus,
      text: t.premium.featBonusText(PREMIUM_WEEKLY_BONUS),
      onClick: premium ? () => ui.setSidebar('pupsobank') : undefined,
    },
  ];

  return (
    <div className="form-pad premium-screen">
      <div className="prem-hero">
        <div className="prem-rays" />
        <div className="prem-glow" />
        {Array.from({ length: 14 }, (_, i) => (
          <i key={i} className="prem-spark" style={{ '--a': `${(360 / 14) * i}deg`, '--d': `${(i % 5) * 0.45}s` } as React.CSSProperties} />
        ))}
        <PremiumStar size={112} className="prem-star" />
      </div>
      <h2 className="prem-title">{t.premium.title}</h2>
      <p className="prem-sub muted-text">
        {premium && me.premiumUntil
          ? isPremiumForever(me.premiumUntil)
            ? t.premium.activeForever
            : t.premium.activeUntil(until(me.premiumUntil))
          : t.premium.subtitle}
      </p>

      {premium && <BonusButton />}

      <div className="prem-features">
        {features.map((f) => (
          <button key={f.title} className="prem-feature" onClick={f.onClick} disabled={!f.onClick}>
            <span className="prem-feature-icon" style={{ background: f.color }}>
              {f.icon}
            </span>
            <span className="prem-feature-body">
              <b>{f.title}</b>
              <small>{f.text}</small>
            </span>
          </button>
        ))}
      </div>

      {!(premium && isPremiumForever(me.premiumUntil)) && (
        <div className="prem-pay">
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
        </div>
      )}
      <PromoBox />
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
