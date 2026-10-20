import type { Achievement, BigLike, ClickerItem, ClickerPage, ClickerState, CoreItem, GoldenKind } from '@timba/shared';
import {
  ACHIEVEMENTS,
  ACH_BONUS,
  Big,
  CLICKER_ITEMS,
  CLICKER_PAGES,
  CORE_BONUS,
  CORE_ITEMS,
  E,
  milestoneMult,
  nextMilestone,
  achievementValue,
  achievementsEarned,
  affordable,
  buyCore,
  buyItem,
  bulkPrice,
  clickerStats,
  comboMult,
  corePrice,
  earn,
  formatBig,
  freshClicker,
  incomeTier,
  maxLevel,
  normalizeClicker,
  offlineGain,
  prestige,
  prestigeGain,
  prestigeNeed,
  rollGolden,
  serializeClicker,
} from '@timba/shared';
import { type CSSProperties, useEffect, useMemo, useRef, useState } from 'react';
import { t } from '../../strings';
import { get, post } from '../../lib/api';
import { toastError } from '../../store';
import { Confirm, Modal, Spinner } from '../ui';
import { buzz, flushSaves, load, postScore, save } from './common';

/**
 * Тимба Кликер. Нажимайте на звезду, покупайте улучшения на четырёх страницах (у каждого есть предел
 * покупок), собирайте золотые звёзды. Игра копит добычу и когда закрыта (страница «Фон»), а за
 * большой заход можно переродиться: ядра дают вечный бонус. Числа вплоть до QQQQQQT (1e102).
 * Вся арифметика в shared/src/clicker.ts.
 */

type Tab = ClickerPage | 'core' | 'ach';
const TABS: Tab[] = [...CLICKER_PAGES, 'core', 'ach'];
const QTY: (1 | 10 | 100 | 'max')[] = [1, 10, 100, 'max'];
/** «Клик-шторм» длится столько секунд */
const STORM_SECS = 15;
/** звёзды дождя висят столько мс */
const RAIN_LIFE_MS = 4500;

const pct = (v: number) => formatBig(Math.round(v * 1000) / 10);
/** доли процента («0,01») для мелких шагов */
const pctFine = (v: number) => String(Math.round(v * 10_000) / 100).replace('.', ',');
const PERCENT_EFFECTS = ['power', 'clickpower', 'resonance', 'crit', 'discount', 'offeff', 'combostep', 'raingain', 'achboost', 'coreboost', 'echo', 'autocombo'];

/** «красный», «синий»… по оттенку фона */
const hueName = (hue: number) => t.clicker.colors[Math.min(t.clicker.colors.length - 1, Math.floor(((hue + 15) % 360) / 33))]!;
const roman = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
const achName = (a: Achievement) => `${t.clicker.achKinds[a.kind]} ${roman[ACHIEVEMENTS.filter((x) => x.kind === a.kind).indexOf(a)] ?? ''}`;
const achNeed = (a: Achievement) => t.clicker.achNeed[a.kind]!(a.kind === 'total' ? num(E(1, a.need)) : num(a.need));
const num = (v: BigLike) => formatBig(v);

/** «3 ч 12 мин», «5 мин», «40 с» */
function duration(sec: number): string {
  const tm = t.clicker.time;
  const s = Math.floor(sec);
  if (s >= 3600) {
    const m = Math.floor((s % 3600) / 60);
    return `${tm.h(Math.floor(s / 3600))}${m ? ` ${tm.m(m)}` : ''}`;
  }
  return s >= 60 ? tm.m(Math.floor(s / 60)) : tm.s(s);
}

/** Что даёт один уровень улучшения, словами */
function effectText(item: ClickerItem): string {
  const r = t.clicker;
  if (item.click) return r.clickEffect(num(item.click));
  if (item.sec) return r.secEffect(num(item.sec));
  const step = item.step!;
  if (item.effect === 'synergy') return r.boost.synergy!(pctFine(step));
  if (item.effect === 'hunter') return r.boost.hunter!('');
  return r.boost[item.effect!]!(PERCENT_EFFECTS.includes(item.effect!) ? pct(step) : num(step));
}

function coreEffectText(item: CoreItem): string {
  const c = t.clicker.core[item.effect]!;
  if (item.effect === 'start') return c('');
  if (item.effect === 'discount' || item.effect === 'offeff' || item.effect === 'combo' || item.effect === 'memory' || item.effect === 'synth') return c(pct(item.step));
  return c(num(item.step));
}

interface Pop {
  id: number;
  x: number;
  y: number;
  text: string;
  crit: boolean;
}

/** a spark that flies off the star */
interface Bit {
  id: number;
  x: number;
  y: number;
  dx: number;
  dy: number;
  emoji: string;
}

const SPARKS = ['✨', '⭐', '💫', '🌟'];

export function Clicker() {
  // the save is read once; whatever was earned while the game was closed is added at once
  const init = useRef<{ state: ClickerState; away: { seconds: number; gained: Big } | null } | null>(null);
  if (!init.current) {
    const now = Date.now();
    const state = normalizeClicker(load<unknown>('clicker', null), now);
    const away = offlineGain(state, now);
    init.current = { state: away.gained.gt(0) ? { ...earn(state, away.gained), savedAt: now } : { ...state, savedAt: now }, away: away.gained.gt(0) && away.seconds >= 10 ? away : null };
  }
  const [st, setSt] = useState<ClickerState>(init.current.state);
  const [away, setAway] = useState(init.current.away);
  const [tab, setTab] = useState<Tab>('click');
  const [qty, setQty] = useState<1 | 10 | 100 | 'max'>(1);
  const [pops, setPops] = useState<Pop[]>([]);
  const [bits, setBits] = useState<Bit[]>([]);
  const [golden, setGolden] = useState<{ x: number; y: number } | null>(null);
  const [rain, setRain] = useState<{ id: number; x: number; y: number }[]>([]);
  const [frenzy, setFrenzy] = useState(0);
  const [storm, setStorm] = useState(0);
  const [combo, setCombo] = useState(0);
  const [shake, setShake] = useState(false);
  const [confirm, setConfirm] = useState<'prestige' | 'reset' | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [toastText, setToastText] = useState<string | null>(null);

  // what counts for the numbers: the levels, the cores and how many achievements there are
  const achIds = achievementsEarned(st);
  const stats = useMemo(() => clickerStats(st), [st.levels, st.coreLevels, st.coresTotal, achIds.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const stRef = useRef(st);
  stRef.current = st;
  const statsRef = useRef(stats);
  statsRef.current = stats;
  const frenzyUntil = useRef(0);
  const frenzyX = useRef(1);
  const stormUntil = useRef(0);
  const comboRef = useRef({ n: 0, last: 0 });
  const goldenRef = useRef<{ x: number; y: number } | null>(null);
  goldenRef.current = golden;
  const rainRef = useRef<{ id: number }[]>([]);
  rainRef.current = rain;
  const catchRef = useRef<() => void>(() => {});
  const catchRainRef = useRef<(id: number) => void>(() => {});

  const showToast = (text: string) => {
    setToastText(text);
    setTimeout(() => setToastText((cur) => (cur === text ? null : cur)), 3000);
  };

  // production: by the real time that passed, so a throttled background tab loses nothing; a long
  // gap (the phone slept) is treated as time away, with the efficiency and the limit of the background
  useEffect(() => {
    let last = Date.now();
    const id = setInterval(() => {
      const now = Date.now();
      const dt = (now - last) / 1000;
      last = now;
      const sx = statsRef.current;
      if (dt > 45) {
        // the phone slept: the time away counts in full, there is no limit on it
        const gained = sx.perSec.mul(dt * sx.offEff * sx.offMult).floor();
        if (gained.gt(0)) {
          setSt((s) => earn(s, gained));
          setAway({ seconds: dt, gained });
        }
        return;
      }
      const boost = now < frenzyUntil.current ? frenzyX.current : 1;
      if (!sx.perSec.isZero) setSt((s) => earn(s, sx.perSec.mul(boost * dt)));
      setFrenzy(boost > 1 ? Math.ceil((frenzyUntil.current - now) / 1000) : 0);
      setStorm(now < stormUntil.current ? Math.ceil((stormUntil.current - now) / 1000) : 0);
      // the combo falls apart when the taps stop
      const c = comboRef.current;
      if (c.n > 0 && now - c.last > sx.comboGapMs) {
        c.n = 0;
        setCombo(0);
      }
    }, 100);
    return () => clearInterval(id);
  }, []);

  // saved on a timer, on every purchase and when the game or the page closes
  useEffect(() => {
    const persist = () => save('clicker', serializeClicker({ ...stRef.current, savedAt: Date.now() }));
    const id = setInterval(persist, 2000);
    // a phone that hides the page may never fire pagehide: the latest state must be queued before the
    // page-wide listener in common.tsx sends the queue to the server
    const onHide = () => {
      if (document.visibilityState !== 'hidden') return;
      persist();
      flushSaves(true);
    };
    window.addEventListener('pagehide', persist);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      clearInterval(id);
      window.removeEventListener('pagehide', persist);
      document.removeEventListener('visibilitychange', onHide);
      persist();
    };
  }, []);
  useEffect(() => {
    save('clicker', serializeClicker({ ...stRef.current, savedAt: Date.now() }));
  }, [st.levels, st.coreLevels, st.resets, st.epoch]);
  // the rating of the month counts rebirths: every rebirth goes there, and the number of rebirths when the game opens
  useEffect(() => {
    if (st.resets > 0) postScore('clicker', st.resets);
  }, [st.resets]);

  // a golden star shows up now and then: catch it for a bonus, the frenzy, a click storm or a star rain
  // (the timers of the visible star live outside this effect: buying «Золотой поток» restarts the effect,
  // and a star must neither hang on the screen for ever nor be caught by a hunter timer of the old one)
  const goldenTimers = useRef<{ hide?: ReturnType<typeof setTimeout>; hunt?: ReturnType<typeof setTimeout> }>({});
  useEffect(() => {
    const id = setInterval(() => {
      if (Math.random() < statsRef.current.goldenChance) {
        const timers = goldenTimers.current;
        setGolden({ x: 8 + Math.random() * 78, y: 6 + Math.random() * 40 });
        clearTimeout(timers.hide);
        timers.hide = setTimeout(() => setGolden(null), statsRef.current.goldenLife * 1000);
        // «Охотник за звёздами» catches it by itself
        const delay = statsRef.current.hunterDelay;
        clearTimeout(timers.hunt);
        if (delay > 0) timers.hunt = setTimeout(() => goldenRef.current && catchRef.current(), delay * 1000);
      }
    }, stats.goldenEvery * 1000);
    return () => clearInterval(id);
  }, [stats.goldenEvery]);
  useEffect(
    () => () => {
      clearTimeout(goldenTimers.current.hide);
      clearTimeout(goldenTimers.current.hunt);
    },
    [],
  );

  // the background changes colour with the income; a new step is announced
  const tier = incomeTier(stats.perSec.mul(frenzy ? frenzyX.current : 1));
  const prevTier = useRef(tier.tier);
  useEffect(() => {
    if (tier.tier > prevTier.current && tier.tier > 1) showToast(t.clicker.tierUp(hueName(tier.hue)));
    prevTier.current = tier.tier;
  }, [tier.tier]); // eslint-disable-line react-hooks/exhaustive-deps

  // a new achievement
  const seenAch = useRef(new Set(achIds));
  useEffect(() => {
    for (const a of ACHIEVEMENTS) {
      if (achIds.includes(a.id) && !seenAch.current.has(a.id)) {
        seenAch.current.add(a.id);
        showToast(t.clicker.achDone(achName(a)));
        buzz(30);
      }
    }
  }, [achIds.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const addPop = (x: number, y: number, text: string, crit = false) => {
    const pop = { id: Math.random(), x, y, text, crit };
    setPops((p) => [...p.slice(-10), pop]);
    setTimeout(() => setPops((p) => p.filter((q) => q.id !== pop.id)), 800);
  };

  const burst = (x: number, y: number, n: number) => {
    const fresh: Bit[] = Array.from({ length: n }, () => {
      const a = Math.random() * Math.PI * 2;
      const d = 40 + Math.random() * 60;
      return { id: Math.random(), x, y, dx: Math.cos(a) * d, dy: Math.sin(a) * d - 20, emoji: SPARKS[Math.floor(Math.random() * SPARKS.length)]! };
    });
    setBits((b) => [...b.slice(-30), ...fresh]);
    setTimeout(() => setBits((b) => b.filter((q) => !fresh.includes(q))), 700);
  };

  const click = (e: React.PointerEvent) => {
    const sx = statsRef.current;
    const now = Date.now();
    const crit = Math.random() < sx.critChance;
    const c = comboRef.current;
    c.n = now - c.last > sx.comboGapMs ? 1 : c.n + 1;
    c.last = now;
    setCombo(c.n);
    const boost = (now < frenzyUntil.current ? frenzyX.current : 1) * (now < stormUntil.current ? sx.stormMult : 1);
    const gain = sx.perClick.mul((crit ? sx.critMult : 1) * boost * comboMult(c.n, sx));
    setSt((s) => ({ ...earn(s, gain), clicks: s.clicks + 1, bestCombo: Math.max(s.bestCombo, c.n) }));
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    addPop(x, y, `${crit ? '⚡ ' : '+'}${num(gain)}`, crit);
    burst(x, y, crit ? 8 : c.n >= 20 ? 4 : 2);
    if (crit) {
      buzz(10);
      setShake(true);
      setTimeout(() => setShake(false), 260);
    }
  };

  const catchRainStar = (id: number) => {
    // a star the hunter has already taken is not taken twice
    if (!rainRef.current.some((q) => q.id === id)) return;
    const sx = statsRef.current;
    setRain((r) => r.filter((q) => q.id !== id));
    const bonus = sx.perSec.mul(sx.rainSecs).max(sx.perClick.mul(10));
    setSt((s) => earn(s, bonus));
    addPop(150, 60, t.clicker.rainGain(num(bonus)), true);
    buzz(12);
  };
  catchRainRef.current = catchRainStar;

  /** what a golden star does; the echo plays it once more */
  const applyGolden = (kind: GoldenKind) => {
    const sx = statsRef.current;
    if (kind === 'lucky') {
      const bonus = sx.perSec.mul(sx.goldenSecs).max(sx.perClick.mul(50));
      setSt((s) => earn(s, bonus));
      addPop(150, 40, t.clicker.goldenGain(num(bonus)), true);
    } else if (kind === 'frenzy') {
      frenzyX.current = sx.frenzyMult;
      frenzyUntil.current = Date.now() + sx.frenzySecs * 1000;
      setFrenzy(sx.frenzySecs);
      showToast(t.clicker.frenzyStart(sx.frenzyMult));
    } else if (kind === 'storm') {
      stormUntil.current = Date.now() + STORM_SECS * 1000;
      setStorm(STORM_SECS);
      showToast(t.clicker.stormStart(sx.stormMult));
    } else {
      showToast(t.clicker.rainStart);
      for (let k = 0; k < sx.rainStars; k++) {
        setTimeout(() => {
          const star = { id: Math.random(), x: 6 + Math.random() * 80, y: 8 + Math.random() * 45 };
          setRain((r) => [...r, star]);
          setTimeout(() => setRain((r) => r.filter((q) => q.id !== star.id)), RAIN_LIFE_MS);
          // the hunter picks the star up a moment after it appears
          if (sx.hunterDelay > 0) setTimeout(() => catchRainRef.current(star.id), Math.min(sx.hunterDelay * 600, RAIN_LIFE_MS - 300));
        }, k * 350);
      }
    }
  };

  const catchGolden = () => {
    const sx = statsRef.current;
    clearTimeout(goldenTimers.current.hide);
    clearTimeout(goldenTimers.current.hunt);
    setGolden(null);
    setSt((s) => ({ ...s, goldens: s.goldens + 1 }));
    buzz(25);
    burst(150, 120, 10);
    applyGolden(rollGolden(Math.random()));
    if (Math.random() < sx.echoChance) {
      setTimeout(() => {
        showToast(t.clicker.echo);
        applyGolden(rollGolden(Math.random()));
      }, 600);
    }
  };
  catchRef.current = catchGolden;

  // purchases and the rebirth are applied to the latest state (not to the one of the last render), otherwise
  // the points earned since that render, or a click made in the same frame, would be thrown away with it
  const buy = (id: string, count: number) => {
    setSt((s) => buyItem(s, id, count) ?? s);
    buzz(8);
  };

  const need = prestigeNeed(st.resets);
  const gain = prestigeGain(st.run, st.resets);
  const canRebirth = gain.gte(1);
  const doPrestige = () => {
    if (!prestige(stRef.current)) return;
    setSt((s) => prestige(s) ?? s);
    setTab('click');
    frenzyUntil.current = 0;
    stormUntil.current = 0;
    setRain([]);
    showToast(t.clicker.coreDone(num(gain)));
    buzz(60);
  };

  const items = CLICKER_ITEMS.filter((i) => i.page === tab);
  // the list of upgrades is worked out a few times a second (and at once after a purchase), not on every tick of the income:
  // on a phone ninety rows of big-number arithmetic ten times a second made the screen stutter
  const [shopPoints, setShopPoints] = useState(st.points);
  useEffect(() => {
    const id = setInterval(() => setShopPoints(stRef.current.points), 500);
    return () => clearInterval(id);
  }, []);
  useEffect(() => setShopPoints(stRef.current.points), [st.levels, st.coreLevels, st.cores, tab, qty]);

  const row = (item: ClickerItem) => {
    const owned = st.levels[item.id] ?? 0;
    const maxLv = maxLevel(item, st);
    const room = maxLv - owned;
    const want = qty === 'max' ? room : Math.min(qty, room);
    const can = affordable(item, owned, maxLv, shopPoints, stats.priceFactor, want);
    // the price shown is of what a tap buys now (or of one level when nothing is affordable)
    const n = can || Math.min(1, room);
    const price = bulkPrice(item, owned, n, stats.priceFactor);
    const done = room <= 0;
    return (
      <button key={item.id} className={`clicker-item${done ? ' maxed' : ''}`} disabled={done || can < 1} onClick={() => buy(item.id, n)}>
        <span className="clicker-icon">{item.icon}</span>
        <span className="clicker-item-body">
          <b>
            {t.clicker.items[item.id]} <i className="clicker-lv">{t.clicker.level(owned, maxLv)}</i>
          </b>
          <small>{effectText(item)}</small>
          {(item.click || item.sec) && <small className="clicker-ms">{t.clicker.milestone(nextMilestone(owned) ?? 0, milestoneMult(owned))}</small>}
        </span>
        <span className="clicker-price">{done ? t.clicker.maxed : `${n > 1 ? `×${n} ` : ''}⭐ ${num(price)}`}</span>
      </button>
    );
  };

  const shop = useMemo(() => items.map(row), [tab, qty, shopPoints, st.levels, st.coreLevels, stats]); // eslint-disable-line react-hooks/exhaustive-deps

  const coreRow = (item: CoreItem) => {
    const owned = st.coreLevels[item.id] ?? 0;
    const done = owned >= item.max;
    const price = corePrice(item, owned);
    return (
      <button key={item.id} className={`clicker-item${done ? ' maxed' : ''}`} disabled={done || st.cores.lt(price)} onClick={() => setSt((s) => buyCore(s, item.id) ?? s)}>
        <span className="clicker-icon">{item.icon}</span>
        <span className="clicker-item-body">
          <b>
            {t.clicker.items[item.id]} <i className="clicker-lv">{t.clicker.level(owned, item.max)}</i>
          </b>
          <small>{coreEffectText(item)}</small>
        </span>
        <span className="clicker-price">{done ? t.clicker.maxed : t.clicker.corePrice(num(price))}</span>
      </button>
    );
  };

  const achRow = (a: Achievement) => {
    const done = achIds.includes(a.id);
    const have = achievementValue(st, a.kind);
    return (
      <div key={a.id} className={`clicker-item ach${done ? ' done' : ''}`}>
        <span className="clicker-icon">{done ? a.icon : '🔒'}</span>
        <span className="clicker-item-body">
          <b>{achName(a)}</b>
          <small>{achNeed(a)}</small>
        </span>
        <span className="clicker-price">{done ? '✓' : `${Math.min(have, a.need)}/${a.need}`}</span>
      </div>
    );
  };

  const cmult = comboMult(combo, stats);
  const style = { '--tier-h': tier.hue, '--tier-i': tier.tier / 24 } as CSSProperties;
  const classes = ['game', 'clicker', 'tiered', shake ? 'shake' : '', frenzy ? 'is-frenzy' : '', storm ? 'is-storm' : ''].filter(Boolean).join(' ');

  return (
    <div className={classes} style={style}>
      <div className="clicker-bg" aria-hidden />
      {away && (
        <button className="clicker-away" onClick={() => setAway(null)}>
          <span>🌙 {t.clicker.away(duration(away.seconds), num(away.gained))}</span>
          <b>{t.clicker.awayClose}</b>
        </button>
      )}
      <div className="clicker-score">
        <b>{formatBig(st.points.floor())}</b>
        <span className="muted-text">
          {t.clicker.points} · {t.clicker.perClick(num(stats.perClick))} · {t.clicker.perSec(num(stats.perSec.mul(frenzy ? frenzyX.current : 1)))}
        </span>
        {stats.critChance > 0 && <span className="muted-text">{t.clicker.crit(Math.round(stats.critChance * 100), stats.critMult)}</span>}
        <span className="clicker-tier">{t.clicker.tierLabel(tier.tier, hueName(tier.hue))}</span>
      </div>
      <div className="clicker-events">
        {frenzy > 0 && <div className="clicker-frenzy">{t.clicker.frenzy(frenzyX.current, frenzy)}</div>}
        {storm > 0 && <div className="clicker-frenzy storm">{t.clicker.storm(stats.stormMult, storm)}</div>}
      </div>
      <div className="clicker-stage">
        <button className={`clicker-button${frenzy ? ' frenzy' : ''}${storm ? ' storm' : ''}${combo >= 10 ? ' hot' : ''}${combo >= 40 ? ' blaze' : ''}`} onPointerDown={click}>
          <span>⭐</span>
          {pops.map((p) => (
            <i key={p.id} className={`clicker-pop${p.crit ? ' crit' : ''}`} style={{ left: p.x, top: p.y }}>
              {p.text}
            </i>
          ))}
          {bits.map((b) => (
            <i key={b.id} className="clicker-bit" style={{ left: b.x, top: b.y, '--dx': `${b.dx}px`, '--dy': `${b.dy}px` } as CSSProperties}>
              {b.emoji}
            </i>
          ))}
        </button>
        <div className={`clicker-combo${combo >= 2 ? ' on' : ''}`}>
          <div className="clicker-combo-bar">
            <i style={{ width: `${Math.min(100, (combo / stats.comboCap) * 100)}%` }} />
          </div>
          <small>{combo >= 2 ? t.clicker.combo(combo, (Math.round(cmult * 100) / 100).toString().replace('.', ',')) : t.clicker.comboHint}</small>
        </div>
      </div>
      {golden && (
        <button className="clicker-golden" style={{ left: `${golden.x}%`, top: `${golden.y}%` }} onClick={catchGolden}>
          🌟
        </button>
      )}
      {rain.map((r) => (
        <button key={r.id} className="clicker-golden rain" style={{ left: `${r.x}%`, top: `${r.y}%` }} onClick={() => catchRainStar(r.id)}>
          ⭐
        </button>
      ))}
      {toastText && <div className="clicker-toast">{toastText}</div>}

      <div className="clicker-tabs" role="tablist">
        {TABS.map((tb) => (
          <button key={tb} role="tab" aria-selected={tab === tb} className={`clicker-tab${tab === tb ? ' on' : ''}`} onClick={() => setTab(tb)}>
            <span>{t.clicker.pageIcons[tb]}</span>
            {t.clicker.pages[tb]}
            {tb === 'core' && canRebirth && <i className="clicker-dot" />}
          </button>
        ))}
      </div>

      {tab !== 'core' && tab !== 'ach' && (
        <>
          {tab === 'offline' && (
            <div className="clicker-note">
              <b>{t.clicker.offlineTitle}</b>
              <small>{t.clicker.offlineText(num(stats.perSec.mul(stats.offEff * stats.offMult)), Math.round(stats.offEff * 100), stats.offMult)}</small>
            </div>
          )}
          {(tab === 'click' || tab === 'auto') && (
            <div className="clicker-qty" role="group" aria-label={t.clicker.qty}>
              {QTY.map((q) => (
                <button key={q} className={qty === q ? 'on' : ''} onClick={() => setQty(q)}>
                  {q === 'max' ? t.clicker.max : `×${q}`}
                </button>
              ))}
            </div>
          )}
          <div className="clicker-shop">{shop}</div>
        </>
      )}

      {tab === 'ach' && (
        <div className="clicker-shop">
          <div className="clicker-note">
            <b>{t.clicker.achTitle}</b>
            <small>{t.clicker.achText(achIds.length, ACHIEVEMENTS.length, pct(ACH_BONUS + (st.levels.achboost ?? 0) * CLICKER_ITEMS.find((i) => i.id === 'achboost')!.step!))}</small>
          </div>
          {ACHIEVEMENTS.map(achRow)}
        </div>
      )}

      {tab === 'core' && (
        <div className="clicker-shop">
          <div className="clicker-note">
            <b>{t.clicker.coreTitle}</b>
            <small>{t.clicker.coreText(num(prestigeNeed(0)))}</small>
            <small>{t.clicker.coreHave(num(st.cores), num(st.coresTotal), num(st.coresTotal.mul(CORE_BONUS * 100)))}</small>
            <small>{t.clicker.coreResets(st.resets)}</small>
          </div>
          <button className="clicker-rebirth" disabled={!canRebirth} onClick={() => setConfirm('prestige')}>
            {canRebirth ? t.clicker.coreButton(num(gain)) : t.clicker.coreLocked(num(need), num(st.run))}
          </button>
          {CORE_ITEMS.map(coreRow)}
        </div>
      )}

      <small className="muted-text game-center">{t.clicker.stats(num(st.clicks), num(st.total))}</small>
      <button className="btn text small danger game-center" onClick={() => setConfirm('reset')}>
        {t.clicker.reset}
      </button>
      <button className="btn text small game-center" onClick={() => setRestoring(true)}>
        {t.clicker.restore}
      </button>
      {restoring && (
        <RestoreModal
          onClose={() => setRestoring(false)}
          onRestored={(raw) => {
            const next = normalizeClicker(raw);
            setSt(next);
            save('clicker', serializeClicker(next));
            flushSaves();
            setRestoring(false);
            showToast(t.clicker.restored);
          }}
        />
      )}

      {confirm === 'prestige' && (
        <Confirm title={t.clicker.coreConfirmTitle} text={t.clicker.coreConfirmText(num(gain))} confirmLabel={t.clicker.coreConfirm} danger onConfirm={doPrestige} onClose={() => setConfirm(null)} />
      )}
      {confirm === 'reset' && (
        <Confirm
          title={t.clicker.resetTitle}
          text={t.clicker.resetText}
          confirmLabel={t.clicker.resetConfirm}
          danger
          onConfirm={() => setSt({ ...freshClicker(), epoch: Date.now() })}
          onClose={() => setConfirm(null)}
        />
      )}
    </div>
  );
}

interface Backup {
  id: number;
  savedAt: number;
  resets: number;
  cores: number;
  total: unknown;
  pinned: boolean;
}

/** Earlier saves of the clicker kept by the server (the last hours, and one before every reset): one can be taken back. */
function RestoreModal({ onClose, onRestored }: { onClose: () => void; onRestored: (raw: unknown) => void }) {
  const [list, setList] = useState<Backup[] | null>(null);
  const [pick, setPick] = useState<Backup | null>(null);
  useEffect(() => {
    get<Backup[]>('/api/games/clicker/backups').then(setList).catch((e) => (toastError(e), onClose()));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const restore = async (b: Backup) => {
    try {
      const r = await post<{ saves: Record<string, unknown> }>(`/api/games/clicker/backups/${b.id}/restore`);
      onRestored(r.saves.clicker);
    } catch (e) {
      toastError(e);
    }
  };
  return (
    <Modal title={t.clicker.restore} onClose={onClose}>
      <p className="muted-text">{t.clicker.restoreHint}</p>
      {!list && <Spinner />}
      {list && !list.length && <p className="muted-text">{t.clicker.restoreNone}</p>}
      {list?.map((b) => (
        <button key={b.id} className="btn block" style={{ marginBottom: 8, height: 'auto', padding: '10px 14px', flexDirection: 'column', alignItems: 'flex-start' }} onClick={() => setPick(b)}>
          <b>{new Date(b.savedAt).toLocaleString(t.locale, { dateStyle: 'short', timeStyle: 'short' })}{b.pinned ? ` · ${t.clicker.restoreBeforeReset}` : ''}</b>
          <small className="muted-text">{t.clicker.restoreLine(b.resets, num(b.cores as number), num(Big.decode(b.total)))}</small>
        </button>
      ))}
      {pick && (
        <Confirm
          title={t.clicker.restoreTitle}
          text={t.clicker.restoreText}
          confirmLabel={t.clicker.restore}
          onClose={() => setPick(null)}
          onConfirm={() => void restore(pick)}
        />
      )}
    </Modal>
  );
}
