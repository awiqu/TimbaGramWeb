/**
 * Тимба Кликер: данные улучшений, расчёт добычи, цены, фоновая добыча, перерождение и форматирование
 * больших чисел. Это чистые функции: клиент рисует игру, тесты проверяют арифметику. Числа — `Big`
 * (shared/bignum.ts), поэтому добыча может уйти далеко за 1e308.
 */
import { Big, type BigLike, E } from './bignum.js';

export { Big, E, big } from './bignum.js';
export type { BigLike } from './bignum.js';

/** С какого заработка за один заход можно перерождаться */
export const PRESTIGE_MIN = 1e10;
/** Бонус каждого ядра ко всей добыче, доля */
export const CORE_BONUS = 0.01;
/** КПД фоновой добычи в самом начале (потолка по времени у фона нет) */
export const OFFLINE_BASE_EFF = 0.25;

// ---------- названия чисел ----------

/** Буквы «разрядов»: Q — самый младший, L — самый старший */
const TIERS = ['Q', 'S', 'D', 'G', 'X', 'F', 'L'] as const;
/** Сколько раз подряд может повториться буква разряда (Q, QQ, QQQ — и дальше следующая буква) */
const RUN_MAX = 3;
const UNITS = ['', 'K', 'M', 'B', 'T'] as const;
/** Последний порядок (по 3 нуля), у которого есть название */
export const MAX_NAMED_ORDER = 5 * (RUN_MAX + 1) ** TIERS.length - 1;

/**
 * Название порядка i (число = 1000^i): 1 → K, 2 → M, 3 → B, 4 → T, 5 → Q, 6 → QK … 19 → QQQT,
 * 20 → S, 21 → SK … 39 → SQQQT, 40 → SS … 79 → SSSQQQT, 80 → D … дальше G, X, F, L.
 * Устройство как у счётчика: младший «разряд» — K, M, B, T (пять значений), каждый следующий — повтор
 * своей буквы от 0 до 3 раз. null — выше последнего названия.
 */
export function bigSuffix(i: number): string | null {
  if (i <= 0) return '';
  if (i > MAX_NAMED_ORDER) return null;
  let r = Math.floor(i / 5);
  const runs: number[] = [];
  for (let j = 0; j < TIERS.length; j++) {
    runs.push(r % (RUN_MAX + 1));
    r = Math.floor(r / (RUN_MAX + 1));
  }
  let name = '';
  for (let j = TIERS.length - 1; j >= 0; j--) name += TIERS[j]!.repeat(runs[j]!);
  return name + UNITS[i % 5]!;
}

const trim = (v: number, digits: number) => {
  const s = v.toFixed(digits);
  return (s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s).replace('.', ',');
};

/** 950 → «950», 12 345 → «12,3K», 4,5e18 → «4,5QK», 1e60 → «1S», 1e240 → «1D», выше названий — «1,5e250000» */
export function formatBig(value: BigLike): string {
  const n = Big.of(value);
  if (n.isZero) return '0';
  if (n.e < 3) {
    const v = n.toNumber();
    return v >= 100 || Number.isInteger(v) ? String(Math.floor(v)) : trim(v, v >= 10 ? 1 : 2);
  }
  let i = Math.floor(n.e / 3);
  let v = n.m * 10 ** (n.e - i * 3);
  const digits = v < 10 ? 2 : v < 100 ? 1 : 0;
  // 999,96K округляется до 1000K: это уже 1M
  if (Number(v.toFixed(digits)) >= 1000) {
    v /= 1000;
    i++;
  }
  const suffix = bigSuffix(i);
  if (suffix === null) return `${trim(n.m, 2)}e${n.e}`;
  return trim(v, v < 10 ? 2 : v < 100 ? 1 : 0) + suffix;
}

// ---------- улучшения ----------

export type ClickerPage = 'click' | 'auto' | 'boost' | 'offline';
export const CLICKER_PAGES: readonly ClickerPage[] = ['click', 'auto', 'boost', 'offline'];

/** Что делает улучшение со страниц «Бусты» и «Фон» (за каждый уровень, значение — в `step`) */
export type BoostEffect =
  | 'power' // +step к добыче в секунду (доля: 0,25 = +25%)
  | 'clickpower' // +step к силе клика
  | 'resonance' // клик даёт ещё step от добычи в секунду
  | 'crit' // +step к шансу крита
  | 'critpow' // +step к множителю крита
  | 'auto' // step автокликов в секунду
  | 'golden' // золотая звезда появляется на step секунд чаще
  | 'goldenboost' // золотая звезда даёт ещё step секунд добычи
  | 'discount' // цены ниже на step
  | 'offeff' // фоновая добыча: +step к КПД
  | 'offmult'; // фоновая добыча: ещё +step к множителю

export interface ClickerItem {
  id: string;
  page: ClickerPage;
  icon: string;
  price: Big;
  /** цена растёт в столько раз с каждой покупкой */
  growth: number;
  /** сколько раз можно купить (ядра «Расширение» поднимают предел у всех) */
  max: number;
  /** +к клику за уровень (страница «Клик») */
  click?: Big;
  /** +в секунду за уровень (страница «Авто») */
  sec?: Big;
  effect?: BoostEffect;
  step?: number;
}

/** Число или порядок в таблице: 1500 или [1.5, 21] = 1,5e21 */
type Raw = number | [number, number];
const R = (v: Raw): Big => (typeof v === 'number' ? Big.of(v) : E(v[0], v[1]));

interface Def {
  id: string;
  page: ClickerPage;
  icon: string;
  price: Raw;
  growth: number;
  max: number;
  click?: Raw;
  sec?: Raw;
  effect?: BoostEffect;
  step?: number;
}

const DEFS: Def[] = [
  // ---- Клик: сила нажатия ----
  { id: 'finger', page: 'click', icon: '👆', price: 15, growth: 1.15, max: 100, click: 1 },
  { id: 'glove', page: 'click', icon: '🧤', price: 800, growth: 1.15, max: 100, click: 10 },
  { id: 'lucky', page: 'click', icon: '🍀', price: 25_000, growth: 1.15, max: 80, click: 60 },
  { id: 'magnet', page: 'click', icon: '🧲', price: 600_000, growth: 1.16, max: 80, click: 400 },
  { id: 'hand', page: 'click', icon: '🦾', price: 25_000_000, growth: 1.16, max: 60, click: 5000 },
  { id: 'titan', page: 'click', icon: '🔨', price: 5e9, growth: 1.17, max: 50, click: 2.5e5 },
  { id: 'starfist', page: 'click', icon: '🌟', price: 2e12, growth: 1.17, max: 50, click: 5e7 },
  { id: 'nova', page: 'click', icon: '💥', price: 8e15, growth: 1.18, max: 40, click: 2e10 },
  { id: 'abyss', page: 'click', icon: '🕳️', price: 6e20, growth: 1.18, max: 40, click: 4e14 },
  { id: 'omega', page: 'click', icon: '🔱', price: 4e27, growth: 1.19, max: 30, click: 5e21 },
  { id: 'dragonfist', page: 'click', icon: '🐉', price: [3, 34], growth: 1.19, max: 30, click: [3, 28] },
  { id: 'cometfist', page: 'click', icon: '☄️', price: [5, 44], growth: 1.2, max: 30, click: [4, 38] },
  { id: 'worldfist', page: 'click', icon: '🌍', price: [8, 56], growth: 1.2, max: 28, click: [6, 50] },
  { id: 'godfist', page: 'click', icon: '🙌', price: [1, 72], growth: 1.21, max: 26, click: [8, 65] },
  { id: 'fatefist', page: 'click', icon: '🎴', price: [5, 90], growth: 1.21, max: 25, click: [3, 83] },
  // ---- Авто: добыча в секунду ----
  { id: 'cursor', page: 'auto', icon: '🖱️', price: 50, growth: 1.15, max: 100, sec: 1 },
  { id: 'cat', page: 'auto', icon: '🐈', price: 250, growth: 1.15, max: 100, sec: 5 },
  { id: 'farm', page: 'auto', icon: '🌾', price: 1500, growth: 1.15, max: 100, sec: 25 },
  { id: 'factory', page: 'auto', icon: '🏭', price: 9000, growth: 1.15, max: 100, sec: 120 },
  { id: 'rocket', page: 'auto', icon: '🚀', price: 50_000, growth: 1.15, max: 90, sec: 600 },
  { id: 'robot', page: 'auto', icon: '🤖', price: 250_000, growth: 1.15, max: 90, sec: 3000 },
  { id: 'portal', page: 'auto', icon: '🌀', price: 1_500_000, growth: 1.15, max: 80, sec: 16_000 },
  { id: 'bank', page: 'auto', icon: '🏦', price: 9_000_000, growth: 1.15, max: 80, sec: 90_000 },
  { id: 'galaxy', page: 'auto', icon: '🌌', price: 80_000_000, growth: 1.15, max: 70, sec: 600_000 },
  { id: 'timba', page: 'auto', icon: '👑', price: 750_000_000, growth: 1.15, max: 60, sec: 5_000_000 },
  { id: 'blackhole', page: 'auto', icon: '⚫', price: 8e9, growth: 1.16, max: 50, sec: 4e7 },
  { id: 'timemachine', page: 'auto', icon: '⏳', price: 9e10, growth: 1.16, max: 50, sec: 3.5e8 },
  { id: 'multiverse', page: 'auto', icon: '🪐', price: 1.5e12, growth: 1.16, max: 50, sec: 3e9 },
  { id: 'reality', page: 'auto', icon: '🧬', price: 3e14, growth: 1.17, max: 40, sec: 5e10 },
  { id: 'entropy', page: 'auto', icon: '⚛️', price: 4e16, growth: 1.17, max: 40, sec: 4e13 },
  { id: 'dimension', page: 'auto', icon: '🚪', price: 1e19, growth: 1.18, max: 35, sec: 8e15 },
  { id: 'deity', page: 'auto', icon: '🔆', price: 5e22, growth: 1.18, max: 30, sec: 3e19 },
  { id: 'cosmos', page: 'auto', icon: '🌠', price: 2e27, growth: 1.19, max: 30, sec: 1e24 },
  { id: 'infinity', page: 'auto', icon: '♾️', price: [1, 33], growth: 1.2, max: 25, sec: [5, 29] },
  { id: 'quasar', page: 'auto', icon: '💫', price: [8, 38], growth: 1.2, max: 25, sec: [3, 35] },
  { id: 'hypernova', page: 'auto', icon: '🎆', price: [6, 45], growth: 1.2, max: 25, sec: [2, 42] },
  { id: 'dyson', page: 'auto', icon: '☀️', price: [5, 53], growth: 1.21, max: 25, sec: [1.5, 50] },
  { id: 'akasha', page: 'auto', icon: '📜', price: [4, 62], growth: 1.21, max: 25, sec: [1, 59] },
  { id: 'omniverse', page: 'auto', icon: '🌐', price: [3, 72], growth: 1.22, max: 25, sec: [7, 68] },
  { id: 'creator', page: 'auto', icon: '🎛️', price: [2, 83], growth: 1.22, max: 22, sec: [4, 79] },
  { id: 'absolute', page: 'auto', icon: '🔮', price: [1, 95], growth: 1.22, max: 22, sec: [2, 91] },
  { id: 'beyond', page: 'auto', icon: '🌫️', price: [8, 107], growth: 1.23, max: 20, sec: [1.5, 104] },
  { id: 'glitch', page: 'auto', icon: '👾', price: [5, 122], growth: 1.23, max: 20, sec: [8, 118] },
  { id: 'timbaverse', page: 'auto', icon: '🧿', price: [3, 138], growth: 1.24, max: 20, sec: [4, 134] },
  // ---- Бусты: множители ----
  { id: 'power', page: 'boost', icon: '🔋', price: 5000, growth: 3.2, max: 25, effect: 'power', step: 0.25 },
  { id: 'clickpower', page: 'boost', icon: '💪', price: 2000, growth: 3.2, max: 25, effect: 'clickpower', step: 0.25 },
  { id: 'resonance', page: 'boost', icon: '🔔', price: 2e5, growth: 3, max: 20, effect: 'resonance', step: 0.005 },
  { id: 'crit', page: 'boost', icon: '🎯', price: 1e5, growth: 2.6, max: 20, effect: 'crit', step: 0.02 },
  { id: 'critpow', page: 'boost', icon: '⚡', price: 5e5, growth: 2.5, max: 20, effect: 'critpow', step: 1 },
  { id: 'auto', page: 'boost', icon: '🤚', price: 1e4, growth: 2.4, max: 20, effect: 'auto', step: 0.5 },
  { id: 'golden', page: 'boost', icon: '🌠', price: 3e4, growth: 3, max: 10, effect: 'golden', step: 1.5 },
  { id: 'goldenboost', page: 'boost', icon: '🌟', price: 2e5, growth: 2.4, max: 20, effect: 'goldenboost', step: 15 },
  { id: 'discount', page: 'boost', icon: '🏷️', price: 1e6, growth: 3, max: 20, effect: 'discount', step: 0.01 },
  // ---- Фон: добыча, пока игры нет (по времени она не ограничена) ----
  { id: 'autopilot', page: 'offline', icon: '🛰️', price: 1e4, growth: 2.2, max: 15, effect: 'offeff', step: 0.05 },
  { id: 'overclock', page: 'offline', icon: '🚄', price: 3e5, growth: 2.7, max: 20, effect: 'offmult', step: 0.5 },
];

export const CLICKER_ITEMS: readonly ClickerItem[] = DEFS.map((d) => ({
  id: d.id,
  page: d.page,
  icon: d.icon,
  price: R(d.price),
  growth: d.growth,
  max: d.max,
  ...(d.click !== undefined ? { click: R(d.click) } : {}),
  ...(d.sec !== undefined ? { sec: R(d.sec) } : {}),
  ...(d.effect ? { effect: d.effect, step: d.step } : {}),
}));

export type CoreEffect = 'start' | 'prod' | 'click' | 'discount' | 'cap' | 'offeff';
export interface CoreItem {
  id: string;
  icon: string;
  /** цена в ядрах */
  price: number;
  growth: number;
  max: number;
  effect: CoreEffect;
  step: number;
}

/** Покупки за ядра: остаются навсегда, перерождение их не сбрасывает */
export const CORE_ITEMS: readonly CoreItem[] = [
  { id: 'c_start', icon: '🚀', price: 1, growth: 2, max: 10, effect: 'start', step: 10 },
  { id: 'c_prod', icon: '⚙️', price: 3, growth: 2.5, max: 10, effect: 'prod', step: 1.5 },
  { id: 'c_click', icon: '👊', price: 3, growth: 2.5, max: 10, effect: 'click', step: 1.5 },
  { id: 'c_discount', icon: '💸', price: 5, growth: 2, max: 15, effect: 'discount', step: 0.02 },
  { id: 'c_cap', icon: '🏗️', price: 10, growth: 3, max: 10, effect: 'cap', step: 5 },
  { id: 'c_offline', icon: '🌙', price: 4, growth: 2, max: 5, effect: 'offeff', step: 0.1 },
];

export const clickerItem = (id: string) => CLICKER_ITEMS.find((i) => i.id === id);
export const coreItem = (id: string) => CORE_ITEMS.find((i) => i.id === id);

// ---------- состояние ----------

export interface ClickerState {
  /** сейчас на счету */
  points: Big;
  /** всего заработано за всё время (по нему из двух сохранений выбирается лучшее) */
  total: Big;
  /** заработано с последнего перерождения */
  run: Big;
  /** уровни улучшений четырёх страниц */
  levels: Record<string, number>;
  /** ядра перерождения: можно тратить, а все когда-либо полученные дают +1% к добыче */
  cores: Big;
  coresTotal: Big;
  coreLevels: Record<string, number>;
  /** сколько раз перерождались */
  resets: number;
  /** сколько раз нажали */
  clicks: number;
  savedAt: number;
  /** начало новой эпохи после «Сбросить прогресс» */
  epoch?: number;
}

export function freshClicker(now = Date.now()): ClickerState {
  return { points: Big.ZERO, total: Big.ZERO, run: Big.ZERO, levels: {}, cores: Big.ZERO, coresTotal: Big.ZERO, coreLevels: {}, resets: 0, clicks: 0, savedAt: now };
}

const count = (v: unknown, fallback = 0) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : fallback);

const coreStep = (id: string) => coreItem(id)!.step;

/** Сколько можно купить с учётом ядер «Расширение» */
export const maxLevel = (item: ClickerItem, s: Pick<ClickerState, 'coreLevels'>) => item.max + (s.coreLevels.c_cap ?? 0) * coreStep('c_cap');

/** Читает сохранение любой версии: старое (поле `owned`, числа), битое, чужое — всегда возвращает целое состояние. */
export function normalizeClicker(raw: unknown, now = Date.now()): ClickerState {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const s = freshClicker(now);
  s.points = Big.decode(r.points);
  const legacy = (r.owned ?? r.levels) as Record<string, unknown> | undefined;
  const coreLv = r.coreLevels as Record<string, unknown> | undefined;
  for (const [id, v] of Object.entries(coreLv ?? {})) if (coreItem(id)) s.coreLevels[id] = Math.min(count(v), coreItem(id)!.max);
  for (const item of CLICKER_ITEMS) {
    const lv = count(legacy?.[item.id]);
    if (lv > 0) s.levels[item.id] = Math.min(lv, maxLevel(item, s));
  }
  s.cores = Big.decode(r.cores).floor();
  s.coresTotal = Big.decode(r.coresTotal).floor().max(s.cores);
  s.resets = count(r.resets);
  s.clicks = count(r.clicks);
  s.savedAt = typeof r.savedAt === 'number' && Number.isFinite(r.savedAt) && r.savedAt > 0 ? r.savedAt : now;
  // сохранения до «total»: заработанное ≈ очки на счету + цена купленного
  const hasTotal = Big.decode(r.total).gt(0);
  s.total = hasTotal ? Big.decode(r.total) : s.points.add(spentOn(s));
  const hasRun = r.run !== undefined && Big.decode(r.run).gt(0);
  s.run = hasRun ? Big.decode(r.run).min(s.total) : s.total;
  if (typeof r.epoch === 'number' && Number.isFinite(r.epoch)) s.epoch = r.epoch;
  return s;
}

/** Состояние в виде, который можно положить в JSON (числа, пока влезают, иначе пары [мантисса, порядок]) */
export function serializeClicker(s: ClickerState): Record<string, unknown> {
  return {
    points: s.points.encode(),
    total: s.total.encode(),
    run: s.run.encode(),
    levels: s.levels,
    cores: s.cores.encode(),
    coresTotal: s.coresTotal.encode(),
    coreLevels: s.coreLevels,
    resets: s.resets,
    clicks: s.clicks,
    savedAt: s.savedAt,
    ...(s.epoch !== undefined ? { epoch: s.epoch } : {}),
  };
}

/** Сколько очков потрачено на купленное (без скидок: ориентир для старых сохранений) */
function spentOn(s: ClickerState): Big {
  let sum = Big.ZERO;
  for (const item of CLICKER_ITEMS) {
    const lv = s.levels[item.id] ?? 0;
    if (lv > 0) sum = sum.add(item.price.mul((item.growth ** lv - 1) / (item.growth - 1)));
  }
  return sum;
}

// ---------- расчёт ----------

export interface ClickerStats {
  /** множитель всей добычи (усилители, ядра) */
  prodMult: Big;
  clickMult: Big;
  /** очков за нажатие без крита */
  perClick: Big;
  critChance: number;
  critMult: number;
  /** добыча зданий в секунду */
  buildingsSec: Big;
  /** автокликов в секунду и очков от них в секунду (с критами) */
  autoRate: number;
  autoSec: Big;
  /** всего в секунду */
  perSec: Big;
  /** цены умножаются на это */
  priceFactor: number;
  /** через сколько секунд в среднем может прилететь золотая звезда, и сколько секунд добычи она даёт */
  goldenEvery: number;
  goldenSecs: number;
  /** фон: доля добычи и множитель сверху */
  offEff: number;
  offMult: number;
  startPoints: Big;
}

function boostSum(s: Pick<ClickerState, 'levels'>, effect: BoostEffect): number {
  let sum = 0;
  for (const item of CLICKER_ITEMS) if (item.effect === effect) sum += (s.levels[item.id] ?? 0) * item.step!;
  return sum;
}

export function clickerStats(s: ClickerState): ClickerStats {
  const cl = (id: string) => s.coreLevels[id] ?? 0;
  const coreBonus = Big.ONE.add(s.coresTotal.mul(CORE_BONUS));
  const prodMult = coreBonus.mul((1 + boostSum(s, 'power')) * coreStep('c_prod') ** cl('c_prod'));
  const clickMult = coreBonus.mul((1 + boostSum(s, 'clickpower')) * coreStep('c_click') ** cl('c_click'));
  let baseClick = Big.ONE;
  let baseSec = Big.ZERO;
  for (const item of CLICKER_ITEMS) {
    const lv = s.levels[item.id] ?? 0;
    if (!lv) continue;
    if (item.click) baseClick = baseClick.add(item.click.mul(lv));
    if (item.sec) baseSec = baseSec.add(item.sec.mul(lv));
  }
  const buildingsSec = baseSec.mul(prodMult);
  const perClick = baseClick.mul(clickMult).add(buildingsSec.mul(boostSum(s, 'resonance')));
  const critChance = Math.min(0.6, boostSum(s, 'crit'));
  const critMult = 5 + boostSum(s, 'critpow');
  const autoRate = boostSum(s, 'auto');
  const autoSec = perClick.mul(autoRate * (1 + critChance * (critMult - 1)));
  return {
    prodMult,
    clickMult,
    perClick,
    critChance,
    critMult,
    buildingsSec,
    autoRate,
    autoSec,
    perSec: buildingsSec.add(autoSec),
    priceFactor: Math.max(0.3, 1 - boostSum(s, 'discount') - cl('c_discount') * coreItem('c_discount')!.step),
    goldenEvery: Math.max(5, 20 - boostSum(s, 'golden')),
    goldenSecs: 60 + boostSum(s, 'goldenboost'),
    offEff: Math.min(1, OFFLINE_BASE_EFF + boostSum(s, 'offeff') + cl('c_offline') * coreItem('c_offline')!.step),
    offMult: 1 + boostSum(s, 'offmult'),
    startPoints: cl('c_start') ? Big.from(100 * 10 ** cl('c_start')) : Big.ZERO,
  };
}

/** Цена следующей покупки (мелкие цены — целые) */
export function priceOf(item: ClickerItem, owned: number, priceFactor: number): Big {
  const p = item.price.mul(item.growth ** owned * priceFactor);
  return p.e < 15 ? Big.of(Math.ceil(p.toNumber())) : p;
}

/** Цена `count` покупок подряд */
export function bulkPrice(item: ClickerItem, owned: number, n: number, priceFactor: number): Big {
  if (n <= 0) return Big.ZERO;
  const g = item.growth;
  const p = item.price.mul(((g ** owned * (g ** n - 1)) / (g - 1)) * priceFactor);
  return p.e < 15 ? Big.of(Math.ceil(p.toNumber())) : p;
}

/** Сколько можно купить на `points`, не выходя за предел (не больше `want`) */
export function affordable(item: ClickerItem, owned: number, cap: number, points: Big, priceFactor: number, want = Infinity): number {
  let n = 0;
  let left = points;
  for (let k = owned; k < cap && n < want; k++) {
    const p = priceOf(item, k, priceFactor);
    if (p.gt(left)) break;
    left = left.sub(p);
    n++;
  }
  return n;
}

/** Покупка `count` раз: новое состояние или null, если нельзя */
export function buyItem(s: ClickerState, id: string, n: number): ClickerState | null {
  const item = clickerItem(id);
  if (!item || n < 1) return null;
  const owned = s.levels[id] ?? 0;
  const room = maxLevel(item, s) - owned;
  const k = Math.min(n, room);
  if (k < 1) return null;
  const cost = bulkPrice(item, owned, k, clickerStats(s).priceFactor);
  if (cost.gt(s.points)) return null;
  return { ...s, points: s.points.sub(cost), levels: { ...s.levels, [id]: owned + k } };
}

export const corePrice = (item: CoreItem, owned: number) => Math.ceil(item.price * item.growth ** owned);

export function buyCore(s: ClickerState, id: string): ClickerState | null {
  const item = coreItem(id);
  if (!item) return null;
  const owned = s.coreLevels[id] ?? 0;
  const price = corePrice(item, owned);
  if (owned >= item.max || s.cores.lt(price)) return null;
  return { ...s, cores: s.cores.sub(price), coreLevels: { ...s.coreLevels, [id]: owned + 1 } };
}

/** Заработанное за заход → сколько ядер дало бы перерождение сейчас */
export const prestigeGain = (run: Big): Big => (run.lt(PRESTIGE_MIN) ? Big.ZERO : run.div(PRESTIGE_MIN).sqrt().floor());

/** Перерождение: очки и улучшения четырёх страниц сгорают, ядра и их покупки остаются. */
export function prestige(s: ClickerState, now = Date.now()): ClickerState | null {
  const gain = prestigeGain(s.run);
  if (gain.lt(1)) return null;
  const next: ClickerState = { ...s, points: Big.ZERO, run: Big.ZERO, levels: {}, cores: s.cores.add(gain), coresTotal: s.coresTotal.add(gain), resets: s.resets + 1, savedAt: now };
  next.points = clickerStats(next).startPoints;
  return next;
}

/** Добавить заработанное (клик, секунда, золотая звезда) */
export function earn(s: ClickerState, amount: BigLike): ClickerState {
  const a = Big.of(amount);
  if (a.isZero) return s;
  return { ...s, points: s.points.add(a), total: s.total.add(a), run: s.run.add(a) };
}

/**
 * Добыча, пока игры не было: всё время вдали × добыча в секунду × КПД фона × множитель «Разгона».
 * Предела по времени нет. Золотых звёзд и крит-бонусов вдали нет, но автокликеры работают.
 */
export function offlineGain(s: ClickerState, now: number): { seconds: number; gained: Big } {
  const st = clickerStats(s);
  const seconds = Math.max(0, (now - s.savedAt) / 1000);
  return { seconds, gained: st.perSec.mul(seconds * st.offEff * st.offMult).floor() };
}
