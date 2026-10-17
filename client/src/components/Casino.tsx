import type { CasinoResult, RouletteBet } from '@timba/shared';
import { CASINO_MAX_BET, CASINO_MIN_BET, ROULETTE_RED, SLOT_PAIR, SLOT_SYMBOLS, SLOT_THREE } from '@timba/shared';
import { Coins } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { post } from '../lib/api';
import { loadBank, setBankBalance, toastError, ui, useIsPremium, useStore } from '../store';
import { t } from '../strings';
import { PremiumStar } from './Premium';

/** European wheel order, clockwise from 0 */
const WHEEL = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26];
const color = (n: number) => (n === 0 ? 'green' : ROULETTE_RED.includes(n) ? 'red' : 'black');
const CHIPS = [1, 5, 10, 50, 100, 500];

/** Settings → Казино: slots and the roulette on ТимбаКоины, for TimbaGram Premium. */
export function CasinoHome() {
  const premium = useIsPremium();
  const balance = useStore((s) => s.bank?.balance);
  const [tab, setTab] = useState<'slots' | 'roulette'>('slots');
  const [bet, setBet] = useState(10);
  useEffect(() => {
    void loadBank();
  }, []);

  if (!premium) {
    return (
      <div className="form-pad casino">
        <button className="games-locked" onClick={() => ui.setSidebar('premium')}>
          <PremiumStar size={40} />
          <span>
            <b>{t.casino.locked}</b>
            <small>{t.casino.lockedText}</small>
          </span>
          <span className="btn small prem-pay-btn">{t.premium.getPremium}</span>
        </button>
      </div>
    );
  }
  return (
    <div className="form-pad casino">
      <div className="casino-balance">
        <Coins size={20} />
        <b>{balance === undefined ? '…' : balance === -1 ? '∞' : balance.toLocaleString('ru-RU')}</b>
        <span className="muted-text">ТК</span>
      </div>
      <div className="casino-tabs">
        <button className={tab === 'slots' ? 'on' : ''} onClick={() => setTab('slots')}>
          🎰 {t.casino.slots}
        </button>
        <button className={tab === 'roulette' ? 'on' : ''} onClick={() => setTab('roulette')}>
          🎡 {t.casino.roulette}
        </button>
      </div>
      {tab === 'slots' ? <Slots bet={bet} /> : <Roulette bet={bet} />}
      <BetPicker bet={bet} setBet={setBet} />
      <p className="muted-text casino-note">{t.casino.note}</p>
    </div>
  );
}

function BetPicker({ bet, setBet }: { bet: number; setBet: (n: number) => void }) {
  return (
    <div className="casino-bet">
      <div className="casino-bet-head">
        <span>{t.casino.bet}</span>
        <input
          inputMode="numeric"
          value={bet || ''}
          onChange={(e) => setBet(Math.min(CASINO_MAX_BET, Number(e.target.value.replace(/\D/g, '').slice(0, 5)) || 0))}
        />
        <span className="muted-text">ТК</span>
      </div>
      <div className="casino-chips">
        {CHIPS.map((c) => (
          <button key={c} className={`casino-chip${bet === c ? ' on' : ''}`} onClick={() => setBet(c)}>
            {c}
          </button>
        ))}
      </div>
    </div>
  );
}

const betOk = (bet: number) => bet >= CASINO_MIN_BET && bet <= CASINO_MAX_BET;

// ---------- slots ----------

const STRIP = 24; // symbols a reel scrolls through before it stops

function Slots({ bet }: { bet: number }) {
  const [reels, setReels] = useState<number[][]>(() => [0, 1, 2].map((i) => [(i * 2) % SLOT_SYMBOLS.length]));
  const [spinning, setSpinning] = useState(false);
  const [result, setResult] = useState<CasinoResult | null>(null);
  const [spinId, setSpinId] = useState(0);

  async function spin() {
    if (spinning || !betOk(bet)) return;
    setSpinning(true);
    setResult(null);
    try {
      const r = await post<CasinoResult>('/api/casino/slots', { amount: bet });
      // every reel scrolls a random strip that ends on the server's symbol; later reels scroll longer
      setReels((cur) =>
        r.reels!.map((stop, i) => {
          const len = STRIP + i * 8;
          const strip = Array.from({ length: len }, () => Math.floor(Math.random() * SLOT_SYMBOLS.length));
          return [cur[i]![cur[i]!.length - 1]!, ...strip, stop];
        }),
      );
      setSpinId((n) => n + 1);
      setTimeout(() => {
        setResult(r);
        setBankBalance(r.balance);
        setSpinning(false);
      }, 2300);
    } catch (e) {
      toastError(e);
      setSpinning(false);
    }
  }

  const won = result && result.win > 0;
  return (
    <div className="slots">
      <div className={`slots-machine${won ? ' won' : ''}`}>
        {reels.map((strip, i) => (
          <div key={i} className="slots-window">
            <div
              key={spinId}
              className="slots-strip"
              style={
                {
                  '--shift': `${-(strip.length - 1) * 100}%`,
                  '--dur': `${1.3 + i * 0.4}s`,
                } as React.CSSProperties
              }
            >
              {strip.map((s, k) => (
                <span key={k}>{SLOT_SYMBOLS[s]}</span>
              ))}
            </div>
          </div>
        ))}
        <i className="slots-line" />
      </div>
      <div className={`casino-result${won ? ' win' : ''}`}>
        {result ? (won ? t.casino.won(result.win) : t.casino.lost) : spinning ? t.casino.spinning : t.casino.slotsHint}
      </div>
      <button className="btn block casino-spin" disabled={spinning || !betOk(bet)} onClick={() => void spin()}>
        {t.casino.spin(bet)}
      </button>
      <div className="slots-paytable">
        {SLOT_SYMBOLS.map((s, i) => (
          <span key={s}>
            {s}
            {s}
            {s} ×{SLOT_THREE[i]}
          </span>
        ))}
        {SLOT_SYMBOLS.map((s, i) =>
          SLOT_PAIR[i] ? (
            <span key={`p${s}`}>
              {s}
              {s} ×{SLOT_PAIR[i]}
            </span>
          ) : null,
        )}
      </div>
    </div>
  );
}

// ---------- roulette ----------

type Pick = { type: 'number'; value: number } | { type: 'dozen'; value: 1 | 2 | 3 } | { type: 'red' | 'black' | 'even' | 'odd' | 'low' | 'high' };
const pickKey = (p: Pick) => ('value' in p ? `${p.type}:${p.value}` : p.type);

function Wheel({ angle, spinning }: { angle: number; spinning: boolean }) {
  const r = 100;
  const seg = (2 * Math.PI) / WHEEL.length;
  return (
    <div className="roulette-wheel-wrap">
      <i className="roulette-pointer" />
      <svg viewBox="-110 -110 220 220" className="roulette-wheel" style={{ transform: `rotate(${angle}deg)`, transition: spinning ? 'transform 4s cubic-bezier(.12,.6,.1,1)' : 'none' }}>
        <circle r="108" fill="#6b3f1d" />
        {WHEEL.map((n, i) => {
          const a0 = i * seg - Math.PI / 2 - seg / 2;
          const a1 = a0 + seg;
          const path = `M0 0 L${r * Math.cos(a0)} ${r * Math.sin(a0)} A${r} ${r} 0 0 1 ${r * Math.cos(a1)} ${r * Math.sin(a1)} Z`;
          const mid = a0 + seg / 2;
          return (
            <g key={n}>
              <path d={path} fill={color(n) === 'green' ? '#1f9d55' : color(n) === 'red' ? '#d32f2f' : '#1d1d1f'} stroke="#c9a24a" strokeWidth=".6" />
              <text
                x={86 * Math.cos(mid)}
                y={86 * Math.sin(mid)}
                fill="#fff"
                fontSize="8"
                fontWeight="700"
                textAnchor="middle"
                dominantBaseline="central"
                transform={`rotate(${(mid * 180) / Math.PI + 90} ${86 * Math.cos(mid)} ${86 * Math.sin(mid)})`}
              >
                {n}
              </text>
            </g>
          );
        })}
        <circle r="62" fill="#2b1a0e" stroke="#c9a24a" strokeWidth="2" />
        <circle r="18" fill="#c9a24a" />
        <path d="M0-40 4-4 40 0 4 4 0 40-4 4-40 0-4-4Z" fill="#e6c36a" />
      </svg>
    </div>
  );
}

function Roulette({ bet }: { bet: number }) {
  const [pick, setPick] = useState<Pick>({ type: 'red' });
  const [angle, setAngle] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [result, setResult] = useState<CasinoResult | null>(null);
  const [history, setHistory] = useState<number[]>([]);
  const angleRef = useRef(0);

  async function spin() {
    if (spinning || !betOk(bet)) return;
    setSpinning(true);
    setResult(null);
    try {
      const r = await post<CasinoResult>('/api/casino/roulette', { ...pick, amount: bet } as RouletteBet);
      // the number r.number comes under the pointer at the top after a few full turns
      const idx = WHEEL.indexOf(r.number!);
      const target = -idx * (360 / WHEEL.length);
      const base = angleRef.current - (angleRef.current % 360);
      const next = base + 360 * 5 + target + (Math.random() - 0.5) * 6;
      angleRef.current = next;
      setAngle(next);
      setTimeout(() => {
        setResult(r);
        setBankBalance(r.balance);
        setHistory((h) => [r.number!, ...h].slice(0, 12));
        setSpinning(false);
      }, 4100);
    } catch (e) {
      toastError(e);
      setSpinning(false);
    }
  }

  const simple: { p: Pick; label: string; cls?: string }[] = [
    { p: { type: 'red' }, label: t.casino.red, cls: 'red' },
    { p: { type: 'black' }, label: t.casino.black, cls: 'black' },
    { p: { type: 'even' }, label: t.casino.even },
    { p: { type: 'odd' }, label: t.casino.odd },
    { p: { type: 'low' }, label: '1–18' },
    { p: { type: 'high' }, label: '19–36' },
    { p: { type: 'dozen', value: 1 }, label: '1–12' },
    { p: { type: 'dozen', value: 2 }, label: '13–24' },
    { p: { type: 'dozen', value: 3 }, label: '25–36' },
  ];
  const cur = pickKey(pick);
  const won = result && result.win > 0;
  return (
    <div className="roulette">
      <Wheel angle={angle} spinning={spinning} />
      {history.length > 0 && (
        <div className="roulette-history">
          {history.map((n, i) => (
            <span key={i} className={color(n)}>
              {n}
            </span>
          ))}
        </div>
      )}
      <div className={`casino-result${won ? ' win' : ''}`}>
        {result ? `${t.casino.fell(result.number!)} · ${won ? t.casino.won(result.win) : t.casino.lost}` : spinning ? t.casino.spinning : t.casino.pickBet}
      </div>
      <div className="roulette-simple">
        {simple.map((s) => (
          <button key={pickKey(s.p)} className={`${s.cls ?? ''}${cur === pickKey(s.p) ? ' on' : ''}`} onClick={() => setPick(s.p)} disabled={spinning}>
            {s.label}
          </button>
        ))}
      </div>
      <div className="roulette-grid">
        {Array.from({ length: 37 }, (_, n) => (
          <button
            key={n}
            className={`${color(n)}${cur === `number:${n}` ? ' on' : ''}`}
            onClick={() => setPick({ type: 'number', value: n })}
            disabled={spinning}
          >
            {n}
          </button>
        ))}
      </div>
      <div className="muted-text casino-odds">{t.casino.odds(pick.type === 'number' ? 35 : pick.type === 'dozen' ? 2 : 1)}</div>
      <button className="btn block casino-spin" disabled={spinning || !betOk(bet)} onClick={() => void spin()}>
        {t.casino.spinWheel(bet)}
      </button>
    </div>
  );
}
