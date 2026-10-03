import type { ClickerState } from '@timba/shared';
import { describe, expect, it } from 'vitest';
import {
  CLICKER_ITEMS,
  CORE_ITEMS,
  OFFLINE_BASE_CAP,
  PRESTIGE_MIN,
  affordable,
  bigSuffix,
  betterSave,
  buyCore,
  buyItem,
  bulkPrice,
  clickerStats,
  earn,
  formatBig,
  freshClicker,
  maxLevel,
  normalizeClicker,
  offlineGain,
  prestige,
  prestigeGain,
  priceOf,
} from '@timba/shared';

describe('clicker: big numbers', () => {
  it('names the orders K, M, B, T, Q, QK, QM, QB, QT, QQ, QQK…', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 15, 16].map(bigSuffix)).toEqual(['K', 'M', 'B', 'T', 'Q', 'QK', 'QM', 'QB', 'QT', 'QQ', 'QQK', 'QQQ', 'QQQK']);
  });

  it('formats numbers short, with a comma, rounding up into the next order', () => {
    expect(formatBig(0)).toBe('0');
    expect(formatBig(7)).toBe('7');
    expect(formatBig(0.5)).toBe('0,5');
    expect(formatBig(999)).toBe('999');
    expect(formatBig(1000)).toBe('1K');
    expect(formatBig(12_345)).toBe('12,3K');
    expect(formatBig(999_960)).toBe('1M');
    expect(formatBig(4.5e9)).toBe('4,5B');
    expect(formatBig(1e12)).toBe('1T');
    expect(formatBig(2.5e15)).toBe('2,5Q');
    expect(formatBig(7e18)).toBe('7QK');
    expect(formatBig(1e21)).toBe('1QM');
    expect(formatBig(3.21e24)).toBe('3,21QB');
    expect(formatBig(1e27)).toBe('1QT');
    expect(formatBig(1e30)).toBe('1QQ');
    expect(formatBig(1e33)).toBe('1QQK');
    expect(formatBig(1.5e105)).toBe('1,5e105');
    expect(formatBig(Infinity)).toBe('∞');
  });
});

describe('clicker: economy', () => {
  it('has unique items and every item can be bought at least once at some point', () => {
    const ids = [...CLICKER_ITEMS, ...CORE_ITEMS].map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const i of CLICKER_ITEMS) {
      expect(i.max).toBeGreaterThan(0);
      expect(i.growth).toBeGreaterThan(1);
    }
  });

  it('computes clicks and production from levels, with boosts and cores', () => {
    let s = freshClicker(0);
    expect(clickerStats(s)).toMatchObject({ perClick: 1, perSec: 0 });
    s = { ...s, levels: { finger: 10, glove: 2, cursor: 5, cat: 2 } };
    expect(clickerStats(s)).toMatchObject({ perClick: 1 + 10 + 20, buildingsSec: 5 + 10, perSec: 15 });
    // +25% to production for every level of «Усилитель»; +1% for every core
    s = { ...s, levels: { ...s.levels, power: 2 }, coresTotal: 50 };
    expect(clickerStats(s).buildingsSec).toBeCloseTo(15 * 1.5 * 1.5);
    // autoclicks add to the production
    s = { ...freshClicker(0), levels: { finger: 4, auto: 4 } };
    expect(clickerStats(s)).toMatchObject({ perClick: 5, autoRate: 2, autoSec: 10, perSec: 10 });
  });

  it('prices grow, bulk buys add up, the limit of a level stops the purchase', () => {
    const f = CLICKER_ITEMS.find((i) => i.id === 'finger')!;
    expect(priceOf(f, 0, 1)).toBe(15);
    expect(priceOf(f, 10, 1)).toBe(Math.ceil(15 * 1.15 ** 10));
    expect(bulkPrice(f, 0, 3, 1)).toBeGreaterThanOrEqual(priceOf(f, 0, 1) + priceOf(f, 1, 1) + priceOf(f, 2, 1) - 3);
    expect(affordable(f, 0, 100, 40, 1)).toBe(2);

    let s: ReturnType<typeof freshClicker> | null = { ...freshClicker(0), points: 1e30, levels: { finger: 98 } };
    // two more fit under the limit of 100, the third is refused
    s = buyItem(s, 'finger', 5)!;
    expect(s.levels.finger).toBe(100);
    expect(buyItem(s, 'finger', 1)).toBeNull();
    // the core upgrade «Расширение» lifts the limit of every item by 5 per level
    const s2 = { ...s, cores: 100 };
    const lifted = buyCore(s2, 'c_cap')!;
    expect(maxLevel(f, lifted)).toBe(105);
    expect(buyItem(lifted, 'finger', 10)!.levels.finger).toBe(105);
    // not enough points: nothing is bought
    expect(buyItem({ ...freshClicker(0), points: 14 }, 'finger', 1)).toBeNull();
    expect(buyItem({ ...freshClicker(0), points: 15 }, 'finger', 1)!.points).toBe(0);
  });

  it('discounts lower the prices but never below 30%', () => {
    const s = { ...freshClicker(0), levels: { discount: 20 }, coreLevels: { c_discount: 15 } };
    expect(clickerStats(s).priceFactor).toBeCloseTo(0.5);
    expect(clickerStats({ ...s, coreLevels: { c_discount: 15 }, levels: { discount: 20 } }).priceFactor).toBeGreaterThanOrEqual(0.3);
  });

  it('earns without growing past the limit, and counts the total', () => {
    let s = freshClicker(0);
    s = earn(s, 50);
    expect(s).toMatchObject({ points: 50, total: 50, run: 50 });
    expect(earn(s, -5)).toBe(s);
    expect(earn({ ...s, points: 1e300 }, 1e300).points).toBe(1e300);
  });
});

describe('clicker: background farming', () => {
  it('gives the production while away, at the efficiency of the background, up to the limit', () => {
    const s = { ...freshClicker(0), levels: { cursor: 10 } }; // 10 per second
    const hour = 3600 * 1000;
    // 25% by default
    expect(offlineGain(s, hour).gained).toBe(10 * 3600 * 0.25);
    // not more than 8 hours
    expect(offlineGain(s, 20 * hour).seconds).toBe(OFFLINE_BASE_CAP);
    // a clock set back gives nothing
    expect(offlineGain({ ...s, savedAt: 5000 }, 1000).gained).toBe(0);
    // «Автопилот» and «Батарея» raise the efficiency and the limit
    const up = { ...s, levels: { cursor: 10, autopilot: 15, battery: 5 } };
    const st = clickerStats(up);
    expect(st.offEff).toBeCloseTo(1);
    expect(st.offCap).toBe(OFFLINE_BASE_CAP + 20 * 3600);
    expect(offlineGain(up, 30 * hour).seconds).toBe(st.offCap);
    // the autoclickers work in the background too
    const auto = { ...freshClicker(0), levels: { finger: 4, auto: 4 } };
    expect(offlineGain(auto, hour).gained).toBe(Math.floor(3600 * 10 * 0.25));
  });
});

describe('clicker: rebirth', () => {
  it('gives cores for what was earned, resets the run and keeps the cores and their upgrades', () => {
    expect(prestigeGain(PRESTIGE_MIN - 1)).toBe(0);
    expect(prestigeGain(PRESTIGE_MIN)).toBe(1);
    expect(prestigeGain(PRESTIGE_MIN * 100)).toBe(10);
    let s: ClickerState = { ...freshClicker(0), points: 5e10, total: 5e10, run: 4e12, levels: { cursor: 30, power: 3 }, coreLevels: { c_start: 2 }, clicks: 77 };
    expect(prestige({ ...s, run: 1 })).toBeNull();
    const r = prestige(s, 99)!;
    expect(r).toMatchObject({ run: 0, total: 5e10, levels: {}, cores: 20, coresTotal: 20, resets: 1, clicks: 77, savedAt: 99 });
    // «Стартовый капитал» level 2 = 100 × 10² points to begin with
    expect(r.points).toBe(10_000);
    expect(r.coreLevels).toEqual({ c_start: 2 });
    // the cores buy permanent upgrades, one level at a time, with the limit
    s = { ...r };
    const b = buyCore(s, 'c_prod')!;
    expect(b.coreLevels.c_prod).toBe(1);
    expect(b.cores).toBe(20 - 3);
    expect(buyCore({ ...s, cores: 0 }, 'c_prod')).toBeNull();
    expect(buyCore({ ...s, cores: 1e9, coreLevels: { c_prod: 10 } }, 'c_prod')).toBeNull();
    // every core gives +1% to everything
    expect(clickerStats({ ...freshClicker(0), levels: { cursor: 100 }, coresTotal: 100 }).perSec).toBeCloseTo(200);
  });
});

describe('clicker: saves', () => {
  it('reads a save of the old version (owned, no total) and clamps the levels', () => {
    const s = normalizeClicker({ points: 120, owned: { finger: 3, cat: 500, nonsense: 9 }, savedAt: 1000 }, 5000);
    expect(s.points).toBe(120);
    expect(s.levels).toEqual({ finger: 3, cat: 100 });
    expect(s.savedAt).toBe(1000);
    expect(s.total).toBeGreaterThan(120);
    expect(normalizeClicker(null, 7)).toMatchObject({ points: 0, levels: {}, savedAt: 7 });
    expect(normalizeClicker({ points: -4, levels: { finger: NaN, cat: -1 }, total: 'x' }, 7)).toMatchObject({ points: 0, levels: {} });
  });

  it('a rebirth beats a save from before it, otherwise the more earned wins', () => {
    const a = { total: 1e12, resets: 0, savedAt: 1 };
    expect(betterSave('clicker', a, { total: 5e11, resets: 1, savedAt: 2 })).toBe(true);
    expect(betterSave('clicker', { total: 5e11, resets: 1 }, { total: 9e12, resets: 0 })).toBe(false);
    expect(betterSave('clicker', a, { total: 2e12, resets: 0 })).toBe(true);
    expect(betterSave('clicker', a, { total: 5e11, resets: 0 })).toBe(false);
  });
});
