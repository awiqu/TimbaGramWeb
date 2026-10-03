import type { ClickerState } from '@timba/shared';
import { describe, expect, it } from 'vitest';
import {
  Big,
  CLICKER_ITEMS,
  CORE_ITEMS,
  E,
  MAX_NAMED_ORDER,
  PRESTIGE_MIN,
  affordable,
  betterSave,
  bigSuffix,
  bulkPrice,
  buyCore,
  buyItem,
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
  serializeClicker,
} from '@timba/shared';

const b = (v: number) => Big.of(v);

describe('big numbers: arithmetic', () => {
  it('adds, subtracts, multiplies and divides far beyond a double', () => {
    expect(b(2).add(3).toNumber()).toBe(5);
    expect(b(5).sub(8).isZero).toBe(true);
    expect(b(1e300).mul(1e300).e).toBe(600);
    expect(E(1, 1000).mul(E(5, 1000)).cmp(E(5, 2000))).toBe(0);
    expect(E(1, 2000).div(E(1, 1999)).toNumber()).toBe(10);
    // a number far smaller than the other one changes nothing
    expect(E(1, 100).add(1).cmp(E(1, 100))).toBe(0);
    // cancelling digits (about 15 significant ones are kept)
    expect(b(1e12).add(1).sub(1e12).toNumber()).toBeCloseTo(1, 2);
    expect(E(1, 400).sqrt().cmp(E(1, 200))).toBe(0);
    expect(E(1, 401).sqrt().e).toBe(200);
    expect(b(16).sqrt().toNumber()).toBe(4);
  });

  it('compares, floors, and keeps zero zero', () => {
    expect(b(3).gt(2)).toBe(true);
    expect(E(1, 500).gt(E(9, 499))).toBe(true);
    expect(Big.ZERO.lt(1e-300)).toBe(true);
    expect(Big.ZERO.cmp(0)).toBe(0);
    expect(b(12.9).floor().toNumber()).toBe(12);
    expect(Big.ZERO.mul(E(1, 900)).isZero).toBe(true);
    expect(b(-5).isZero).toBe(true);
    expect(Big.from(NaN).isZero).toBe(true);
    expect(E(1, 400).toNumber()).toBe(Infinity);
  });

  it('is saved as a number while it fits, as a pair after, and reads both (and rubbish)', () => {
    expect(b(1234).encode()).toBe(1234);
    expect(E(1.5, 500).encode()).toEqual([1.5, 500]);
    expect(Big.decode([1.5, 500]).cmp(E(1.5, 500))).toBe(0);
    expect(Big.decode(77).toNumber()).toBe(77);
    for (const junk of [null, 'x', NaN, [1], [NaN, 3], {}, -4]) expect(Big.decode(junk).isZero).toBe(true);
  });
});

describe('big numbers: names', () => {
  it('K, M, B, T, then Q with its repeats, then S, D, G, X, F, L like a counter', () => {
    const names = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, k) => bigSuffix(from + k));
    expect(names(1, 11)).toEqual(['K', 'M', 'B', 'T', 'Q', 'QK', 'QM', 'QB', 'QT', 'QQ', 'QQK']);
    // the end of Q: QQQ…, then S begins
    expect(names(15, 20)).toEqual(['QQQ', 'QQQK', 'QQQM', 'QQQB', 'QQQT', 'S']);
    expect(bigSuffix(19)).toBe('QQQT');
    expect(bigSuffix(20)).toBe('S');
    expect(names(20, 26)).toEqual(['S', 'SK', 'SM', 'SB', 'ST', 'SQ', 'SQK']);
    expect(bigSuffix(39)).toBe('SQQQT');
    expect(bigSuffix(40)).toBe('SS');
    expect(bigSuffix(41)).toBe('SSK');
    expect(bigSuffix(79)).toBe('SSSQQQT');
    expect(bigSuffix(80)).toBe('D');
    expect(bigSuffix(81)).toBe('DK');
    expect(bigSuffix(99)).toBe('DQQQT');
    expect(bigSuffix(100)).toBe('DS');
    expect(bigSuffix(159)).toBe('DSSSQQQT');
    expect(bigSuffix(160)).toBe('DD');
    expect(bigSuffix(319)).toBe('DDDSSSQQQT');
    expect(bigSuffix(320)).toBe('G');
    expect(bigSuffix(1280)).toBe('X');
    expect(bigSuffix(5120)).toBe('F');
    expect(bigSuffix(20480)).toBe('L');
    expect(bigSuffix(MAX_NAMED_ORDER)).toBe('LLLFFFXXXGGGDDDSSSQQQT');
    expect(bigSuffix(MAX_NAMED_ORDER + 1)).toBeNull();
    // every order has its own name
    const all = new Set<string>();
    for (let i = 1; i <= 5000; i++) all.add(bigSuffix(i)!);
    expect(all.size).toBe(5000);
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
    expect(formatBig(1e30)).toBe('1QQ');
    expect(formatBig(1e57)).toBe('1QQQT');
    expect(formatBig(E(1, 60))).toBe('1S');
    expect(formatBig(E(2.5, 63))).toBe('2,5SK');
    expect(formatBig(E(1, 117))).toBe('1SQQQT');
    expect(formatBig(E(1, 240))).toBe('1D');
    expect(formatBig(E(3.2, 243))).toBe('3,2DK');
    expect(formatBig(E(1, 960))).toBe('1G');
    expect(formatBig(E(1, 3840))).toBe('1X');
    expect(formatBig(E(1, 15360))).toBe('1F');
    expect(formatBig(E(1, 61440))).toBe('1L');
    // 999,96 of an order rounds up into the next one
    expect(formatBig(E(9.9996, 62))).toBe('1SK');
    // above the last name: the exponent
    expect(formatBig(E(1.5, 250_000))).toBe('1,5e250000');
  });
});

describe('clicker: economy', () => {
  it('has unique items with sane numbers', () => {
    const ids = [...CLICKER_ITEMS, ...CORE_ITEMS].map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const i of CLICKER_ITEMS) {
      expect(i.max).toBeGreaterThan(0);
      expect(i.growth).toBeGreaterThan(1);
      expect(i.price.gt(0)).toBe(true);
    }
    // the ladder of the generators grows in price and in what it gives
    const auto = CLICKER_ITEMS.filter((i) => i.page === 'auto');
    for (let k = 1; k < auto.length; k++) {
      expect(auto[k]!.price.gt(auto[k - 1]!.price)).toBe(true);
      expect(auto[k]!.sec!.gt(auto[k - 1]!.sec!)).toBe(true);
    }
  });

  it('computes clicks and production from levels, with boosts and cores', () => {
    let s = freshClicker(0);
    expect(clickerStats(s).perClick.toNumber()).toBe(1);
    expect(clickerStats(s).perSec.isZero).toBe(true);
    s = { ...s, levels: { finger: 10, glove: 2, cursor: 5, cat: 2 } };
    expect(clickerStats(s).perClick.toNumber()).toBe(1 + 10 + 20);
    expect(clickerStats(s).perSec.toNumber()).toBe(15);
    // +25% to production for every level of «Усилитель»; +1% for every core
    s = { ...s, levels: { ...s.levels, power: 2 }, coresTotal: b(50) };
    expect(clickerStats(s).buildingsSec.toNumber()).toBeCloseTo(15 * 1.5 * 1.5);
    // autoclicks add to the production
    s = { ...freshClicker(0), levels: { finger: 4, auto: 4 } };
    const st = clickerStats(s);
    expect(st.perClick.toNumber()).toBe(5);
    expect(st.autoRate).toBe(2);
    expect(st.perSec.toNumber()).toBe(10);
  });

  it('prices grow, bulk buys add up, the limit of a level stops the purchase', () => {
    const f = CLICKER_ITEMS.find((i) => i.id === 'finger')!;
    expect(priceOf(f, 0, 1).toNumber()).toBe(15);
    expect(priceOf(f, 10, 1).toNumber()).toBe(Math.ceil(15 * 1.15 ** 10));
    expect(bulkPrice(f, 0, 3, 1).toNumber()).toBeGreaterThanOrEqual(priceOf(f, 0, 1).toNumber() + priceOf(f, 1, 1).toNumber() + priceOf(f, 2, 1).toNumber() - 3);
    expect(affordable(f, 0, 100, b(40), 1)).toBe(2);

    let s: ClickerState | null = { ...freshClicker(0), points: E(1, 60), levels: { finger: 98 } };
    // two more fit under the limit of 100: asking for five buys two
    s = buyItem(s, 'finger', 5)!;
    expect(s.levels.finger).toBe(100);
    expect(buyItem(s, 'finger', 1)).toBeNull();
    // the core upgrade «Расширение» lifts the limit of every item by 5 per level
    const lifted = buyCore({ ...s, cores: b(100) }, 'c_cap')!;
    expect(maxLevel(f, lifted)).toBe(105);
    expect(buyItem(lifted, 'finger', 10)!.levels.finger).toBe(105);
    expect(buyItem({ ...freshClicker(0), points: b(14) }, 'finger', 1)).toBeNull();
    expect(buyItem({ ...freshClicker(0), points: b(15) }, 'finger', 1)!.points.isZero).toBe(true);
    // the expensive items cost more than a double holds, and still can be bought
    const top = CLICKER_ITEMS.find((i) => i.id === 'timbaverse')!;
    const rich: ClickerState = { ...freshClicker(0), points: E(1, 140) };
    expect(priceOf(top, 0, 1).e).toBe(138);
    expect(buyItem(rich, 'timbaverse', 1)!.points.lt(E(1, 140))).toBe(true);
    // far richer: the price is a rounding error, the points stay
    expect(buyItem({ ...rich, points: E(1, 200) }, 'timbaverse', 1)!.points.cmp(E(1, 200))).toBe(0);
  });

  it('discounts lower the prices but never below 30%', () => {
    const s = { ...freshClicker(0), levels: { discount: 20 }, coreLevels: { c_discount: 15 } };
    expect(clickerStats(s).priceFactor).toBeCloseTo(0.5);
    expect(clickerStats({ ...s, coreLevels: { c_discount: 15 }, levels: { discount: 40 } }).priceFactor).toBeGreaterThanOrEqual(0.3);
  });

  it('earns and counts the total, with no upper limit', () => {
    let s = freshClicker(0);
    s = earn(s, 50);
    expect([s.points, s.total, s.run].map((x) => x.toNumber())).toEqual([50, 50, 50]);
    expect(earn(s, -5)).toBe(s);
    const huge = earn({ ...s, points: E(1, 400) }, E(1, 400));
    expect(huge.points.cmp(E(2, 400))).toBe(0);
  });
});

describe('clicker: background farming', () => {
  const hour = 3600 * 1000;

  it('gives the production for the whole time away, with no limit', () => {
    const s = { ...freshClicker(0), levels: { cursor: 10 } }; // 10 per second
    // 25% by default
    expect(offlineGain(s, hour).gained.toNumber()).toBe(10 * 3600 * 0.25);
    // a week away is a week of production, not 8 hours of it
    expect(offlineGain(s, 168 * hour).gained.toNumber()).toBe(10 * 3600 * 168 * 0.25);
    expect(offlineGain(s, 168 * hour).seconds).toBe(168 * 3600);
    // a clock set back gives nothing
    expect(offlineGain({ ...s, savedAt: 5000 }, 1000).gained.isZero).toBe(true);
  });

  it('«Автопилот» raises the share, «Разгон» multiplies it, the autoclickers work too', () => {
    const s = { ...freshClicker(0), levels: { cursor: 10, autopilot: 15 } };
    expect(clickerStats(s).offEff).toBeCloseTo(1);
    expect(offlineGain(s, hour).gained.toNumber()).toBe(10 * 3600);
    const fast = { ...s, levels: { ...s.levels, overclock: 4 } };
    expect(clickerStats(fast).offMult).toBe(3);
    expect(offlineGain(fast, hour).gained.toNumber()).toBe(10 * 3600 * 3);
    const auto = { ...freshClicker(0), levels: { finger: 4, auto: 4 } };
    expect(offlineGain(auto, hour).gained.toNumber()).toBe(Math.floor(3600 * 10 * 0.25));
    // in a huge economy the gain goes beyond a double and stays exact enough
    const mega = { ...freshClicker(0), levels: { timbaverse: 20 } };
    expect(offlineGain(mega, 1000 * hour).gained.e).toBeGreaterThan(140);
  });
});

describe('clicker: rebirth', () => {
  it('gives cores for what was earned, resets the run and keeps the cores and their upgrades', () => {
    expect(prestigeGain(b(PRESTIGE_MIN - 1)).isZero).toBe(true);
    expect(prestigeGain(b(PRESTIGE_MIN)).toNumber()).toBe(1);
    expect(prestigeGain(b(PRESTIGE_MIN * 100)).toNumber()).toBe(10);
    // cores are big numbers too
    expect(prestigeGain(E(1, 410)).cmp(E(1, 200))).toBe(0);
    let s: ClickerState = { ...freshClicker(0), points: b(5e10), total: b(5e10), run: b(4e12), levels: { cursor: 30, power: 3 }, coreLevels: { c_start: 2 }, clicks: 77 };
    expect(prestige({ ...s, run: b(1) })).toBeNull();
    const r = prestige(s, 99)!;
    expect(r).toMatchObject({ levels: {}, resets: 1, clicks: 77, savedAt: 99 });
    expect(r.run.isZero).toBe(true);
    expect(r.total.toNumber()).toBe(5e10);
    expect(r.cores.toNumber()).toBe(20);
    expect(r.coresTotal.toNumber()).toBe(20);
    // «Стартовый капитал» level 2 = 100 × 10² points to begin with
    expect(r.points.toNumber()).toBe(10_000);
    expect(r.coreLevels).toEqual({ c_start: 2 });
    s = { ...r };
    const bought = buyCore(s, 'c_prod')!;
    expect(bought.coreLevels.c_prod).toBe(1);
    expect(bought.cores.toNumber()).toBe(20 - 3);
    expect(buyCore({ ...s, cores: Big.ZERO }, 'c_prod')).toBeNull();
    expect(buyCore({ ...s, cores: b(1e9), coreLevels: { c_prod: 10 } }, 'c_prod')).toBeNull();
    // every core gives +1% to everything
    expect(clickerStats({ ...freshClicker(0), levels: { cursor: 100 }, coresTotal: b(100) }).perSec.toNumber()).toBeCloseTo(200);
  });
});

describe('clicker: saves', () => {
  it('reads a save of the old version (owned, no total) and clamps the levels', () => {
    const s = normalizeClicker({ points: 120, owned: { finger: 3, cat: 500, nonsense: 9 }, savedAt: 1000 }, 5000);
    expect(s.points.toNumber()).toBe(120);
    expect(s.levels).toEqual({ finger: 3, cat: 100 });
    expect(s.savedAt).toBe(1000);
    expect(s.total.gt(120)).toBe(true);
    expect(normalizeClicker(null, 7)).toMatchObject({ levels: {}, savedAt: 7 });
    const junk = normalizeClicker({ points: -4, levels: { finger: NaN, cat: -1 }, total: 'x' }, 7);
    expect(junk.points.isZero).toBe(true);
    expect(junk.levels).toEqual({});
  });

  it('survives a round trip through JSON, also with numbers beyond a double', () => {
    const s: ClickerState = { ...freshClicker(5), points: E(3.5, 500), total: E(8, 612), run: E(8, 612), levels: { cursor: 7 }, cores: E(1, 300), coresTotal: E(2, 300), resets: 3, clicks: 9 };
    const back = normalizeClicker(JSON.parse(JSON.stringify(serializeClicker(s))), 5);
    expect(back.points.cmp(s.points)).toBe(0);
    expect(back.total.cmp(s.total)).toBe(0);
    expect(back.cores.cmp(s.cores)).toBe(0);
    expect(back).toMatchObject({ levels: { cursor: 7 }, resets: 3, clicks: 9 });
    // a small save is plain numbers, as before
    expect(serializeClicker({ ...freshClicker(1), points: b(42), total: b(42) })).toMatchObject({ points: 42, total: 42 });
  });

  it('a rebirth beats a save from before it, otherwise the more earned wins (also beyond a double)', () => {
    const a = { total: 1e12, resets: 0, savedAt: 1 };
    expect(betterSave('clicker', a, { total: 5e11, resets: 1, savedAt: 2 })).toBe(true);
    expect(betterSave('clicker', { total: 5e11, resets: 1 }, { total: 9e12, resets: 0 })).toBe(false);
    expect(betterSave('clicker', a, { total: 2e12, resets: 0 })).toBe(true);
    expect(betterSave('clicker', a, { total: 5e11, resets: 0 })).toBe(false);
    expect(betterSave('clicker', { total: [1, 400] }, { total: [2, 400] })).toBe(true);
    expect(betterSave('clicker', { total: [2, 400] }, { total: [1, 401] })).toBe(true);
    expect(betterSave('clicker', { total: [1, 401] }, { total: 1e300 })).toBe(false);
  });
});
