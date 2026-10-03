import type { BigLike, ClickerItem, ClickerPage, ClickerState, CoreItem } from '@timba/shared';
import {
  Big,
  CLICKER_ITEMS,
  CLICKER_PAGES,
  CORE_BONUS,
  CORE_ITEMS,
  PRESTIGE_MIN,
  affordable,
  buyCore,
  buyItem,
  bulkPrice,
  clickerStats,
  corePrice,
  earn,
  formatBig,
  freshClicker,
  maxLevel,
  normalizeClicker,
  offlineGain,
  prestige,
  prestigeGain,
  serializeClicker,
} from '@timba/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import { t } from '../../strings';
import { Confirm } from '../ui';
import { buzz, load, save } from './common';

/**
 * Тимба Кликер. Нажимайте на звезду, покупайте улучшения на четырёх страницах (у каждого есть предел
 * покупок), собирайте золотые звёзды. Игра копит добычу и когда закрыта (страница «Фон»), а за
 * большой заход можно переродиться: ядра дают вечный бонус. Числа вплоть до QQQQQQT (1e102).
 * Вся арифметика в shared/src/clicker.ts.
 */

type Tab = ClickerPage | 'core';
const TABS: Tab[] = [...CLICKER_PAGES, 'core'];
const QTY: (1 | 10 | 100 | 'max')[] = [1, 10, 100, 'max'];
/** золотая звезда висит столько секунд */
const GOLDEN_MS = 6000;
const FRENZY_MS = 30_000;
const FRENZY_X = 7;

const pct = (v: number) => formatBig(Math.round(v * 1000) / 10);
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
  const asPercent = ['power', 'clickpower', 'resonance', 'crit', 'discount', 'offeff'].includes(item.effect!);
  return r.boost[item.effect!]!(asPercent ? pct(step) : num(step));
}

function coreEffectText(item: CoreItem): string {
  const c = t.clicker.core[item.effect]!;
  if (item.effect === 'discount' || item.effect === 'offeff') return c(pct(item.step));
  return c(num(item.step));
}

interface Pop {
  id: number;
  x: number;
  y: number;
  text: string;
  crit: boolean;
}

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
  const [golden, setGolden] = useState<{ x: number; y: number } | null>(null);
  const [frenzy, setFrenzy] = useState(0);
  const [confirm, setConfirm] = useState<'prestige' | 'reset' | null>(null);
  const [toastText, setToastText] = useState<string | null>(null);

  const stats = useMemo(() => clickerStats(st), [st.levels, st.coreLevels, st.coresTotal]); // eslint-disable-line react-hooks/exhaustive-deps
  const stRef = useRef(st);
  stRef.current = st;
  const statsRef = useRef(stats);
  statsRef.current = stats;
  const frenzyUntil = useRef(0);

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
      const boost = now < frenzyUntil.current ? FRENZY_X : 1;
      if (!sx.perSec.isZero) setSt((s) => earn(s, sx.perSec.mul(boost * dt)));
      setFrenzy(boost > 1 ? Math.ceil((frenzyUntil.current - now) / 1000) : 0);
    }, 100);
    return () => clearInterval(id);
  }, []);

  // saved on a timer, on every purchase and when the game or the page closes
  useEffect(() => {
    const persist = () => save('clicker', serializeClicker({ ...stRef.current, savedAt: Date.now() }));
    const id = setInterval(persist, 2000);
    window.addEventListener('pagehide', persist);
    return () => {
      clearInterval(id);
      window.removeEventListener('pagehide', persist);
      persist();
    };
  }, []);
  useEffect(() => {
    save('clicker', serializeClicker({ ...stRef.current, savedAt: Date.now() }));
  }, [st.levels, st.coreLevels, st.resets, st.epoch]);

  // a golden star shows up now and then: catch it for a bonus or for the frenzy
  useEffect(() => {
    let hide: ReturnType<typeof setTimeout> | undefined;
    const id = setInterval(() => {
      if (Math.random() < 0.35) {
        setGolden({ x: 8 + Math.random() * 78, y: 6 + Math.random() * 40 });
        clearTimeout(hide);
        hide = setTimeout(() => setGolden(null), GOLDEN_MS);
      }
    }, stats.goldenEvery * 1000);
    return () => {
      clearInterval(id);
      clearTimeout(hide);
    };
  }, [stats.goldenEvery]);

  const addPop = (x: number, y: number, text: string, crit = false) => {
    const pop = { id: Math.random(), x, y, text, crit };
    setPops((p) => [...p.slice(-10), pop]);
    setTimeout(() => setPops((p) => p.filter((q) => q.id !== pop.id)), 800);
  };

  const click = (e: React.PointerEvent) => {
    const sx = statsRef.current;
    const crit = Math.random() < sx.critChance;
    const boost = Date.now() < frenzyUntil.current ? FRENZY_X : 1;
    const gain = sx.perClick.mul((crit ? sx.critMult : 1) * boost);
    setSt((s) => ({ ...earn(s, gain), clicks: s.clicks + 1 }));
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    addPop(e.clientX - r.left, e.clientY - r.top, `${crit ? '⚡ ' : '+'}${num(gain)}`, crit);
    if (crit) buzz(10);
  };

  const catchGolden = () => {
    const sx = statsRef.current;
    setGolden(null);
    buzz(25);
    if (Math.random() < 0.5) {
      const bonus = sx.perSec.mul(sx.goldenSecs).max(sx.perClick.mul(50));
      setSt((s) => earn(s, bonus));
      addPop(150, 40, t.clicker.goldenGain(num(bonus)), true);
    } else {
      frenzyUntil.current = Date.now() + FRENZY_MS;
      setFrenzy(Math.ceil(FRENZY_MS / 1000));
    }
  };

  const buy = (id: string, count: number) => {
    const next = buyItem(st, id, count);
    if (next) {
      setSt(next);
      buzz(8);
    }
  };

  const gain = prestigeGain(st.run);
  const canRebirth = gain.gte(1);
  const doPrestige = () => {
    const next = prestige(st);
    if (!next) return;
    setSt(next);
    setTab('click');
    setToastText(t.clicker.coreDone(num(gain)));
    setTimeout(() => setToastText(null), 3000);
    buzz(60);
  };

  const items = CLICKER_ITEMS.filter((i) => i.page === tab);
  
  const row = (item: ClickerItem) => {
    const owned = st.levels[item.id] ?? 0;
    const maxLv = maxLevel(item, st);
    const room = maxLv - owned;
    const want = qty === 'max' ? room : Math.min(qty, room);
    const can = affordable(item, owned, maxLv, st.points, stats.priceFactor, want);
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
        </span>
        <span className="clicker-price">{done ? t.clicker.maxed : `${n > 1 ? `×${n} ` : ''}⭐ ${num(price)}`}</span>
      </button>
    );
  };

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

  return (
    <div className="game clicker">
      {away && (
        <button className="clicker-away" onClick={() => setAway(null)}>
          <span>🌙 {t.clicker.away(duration(away.seconds), num(away.gained))}</span>
          <b>{t.clicker.awayClose}</b>
        </button>
      )}
      <div className="clicker-score">
        <b>{formatBig(st.points.floor())}</b>
        <span className="muted-text">
          {t.clicker.points} · {t.clicker.perClick(num(stats.perClick))} · {t.clicker.perSec(num(stats.perSec.mul(frenzy ? FRENZY_X : 1)))}
        </span>
        {stats.critChance > 0 && <span className="muted-text">{t.clicker.crit(Math.round(stats.critChance * 100), stats.critMult)}</span>}
      </div>
      {frenzy > 0 && <div className="clicker-frenzy">{t.clicker.frenzy(frenzy)}</div>}
      <button className={`clicker-button${frenzy ? ' frenzy' : ''}`} onPointerDown={click}>
        <span>⭐</span>
        {pops.map((p) => (
          <i key={p.id} className={`clicker-pop${p.crit ? ' crit' : ''}`} style={{ left: p.x, top: p.y }}>
            {p.text}
          </i>
        ))}
      </button>
      {golden && (
        <button className="clicker-golden" style={{ left: `${golden.x}%`, top: `${golden.y}%` }} onClick={catchGolden}>
          🌟
        </button>
      )}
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

      {tab !== 'core' && (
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
          <div className="clicker-shop">{items.map(row)}</div>
        </>
      )}

      {tab === 'core' && (
        <div className="clicker-shop">
          <div className="clicker-note">
            <b>{t.clicker.coreTitle}</b>
            <small>{t.clicker.coreText(num(PRESTIGE_MIN))}</small>
            <small>{t.clicker.coreHave(num(st.cores), num(st.coresTotal), num(st.coresTotal.mul(CORE_BONUS * 100)))}</small>
            <small>{t.clicker.coreResets(st.resets)}</small>
          </div>
          <button className="clicker-rebirth" disabled={!canRebirth} onClick={() => setConfirm('prestige')}>
            {canRebirth ? t.clicker.coreButton(num(gain)) : t.clicker.coreLocked(num(PRESTIGE_MIN), num(st.run))}
          </button>
          {CORE_ITEMS.map(coreRow)}
        </div>
      )}

      <small className="muted-text game-center">{t.clicker.stats(num(st.clicks), num(st.total))}</small>
      <button className="btn text small danger game-center" onClick={() => setConfirm('reset')}>
        {t.clicker.reset}
      </button>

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
