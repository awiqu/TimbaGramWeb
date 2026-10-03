/**
 * Тимба Кликер: данные улучшений, расчёт добычи, цены, фоновая добыча, перерождение и форматирование
 * больших чисел (K, M, B, T, Q, QK, QM, QB, QT, QQ, QQK…). Всё это чистые функции: клиент рисует игру,
 * тесты проверяют арифметику. Числа — обычные double: до ~1e300 хватает с запасом.
 */

/** Потолок любых сумм: выше число не растёт (JSON не хранит Infinity) */
export const CLICKER_MAX = 1e300;
/** с какого заработка за одно «забег» можно перерождаться */
export const PRESTIGE_MIN = 1e10;
/** Бонус каждого ядра ко всей добыче, доля */
export const CORE_BONUS = 0.01;
/** Базовый предел фоновой добычи, секунд (8 часов) и КПД фона в самом начале */
export const OFFLINE_BASE_CAP = 8 * 3600;
export const OFFLINE_BASE_EFF = 0.25;

// ---------- большие числа ----------

const SUFFIX_TAIL = ['', 'K', 'M', 'B', 'T'] as const;
/** Дальше этого порядка (1e102) названий уже не придумываем: пишем 1,23e105 */
const MAX_NAMED = 34;

/**
 * Название порядка: 1 → K, 2 → M, 3 → B, 4 → T, 5 → Q, 6 → QK, 7 → QM, 8 → QB, 9 → QT, 10 → QQ, 11 → QQK…
 * (каждая следующая «пятёрка» добавляет ещё одну Q).
 */
export function bigSuffix(i: number): string {
  if (i <= 0) return '';
  if (i < 5) return SUFFIX_TAIL[i]!;
  const g = Math.floor((i - 5) / 5) + 1;
  return 'Q'.repeat(g) + SUFFIX_TAIL[(i - 5) % 5]!;
}

const trim = (v: number, digits: number) => {
  const s = v.toFixed(digits);
  return (s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s).replace('.', ',');
};

/** 950 → «950», 12 345 → «12,3K», 4,5e18 → «4,5QK», 1e33 → «1QQK», 3e105 → «3e105» */
export function formatBig(n: number): string {
  if (!Number.isFinite(n)) return n > 0 ? '∞' : '0';
  if (n < 0) return `−${formatBig(-n)}`;
  if (n < 1000) return n >= 100 || Number.isInteger(n) ? String(Math.floor(n)) : trim(n, n >= 10 ? 1 : 2);
  let i = 1;
  let v = n / 1000;
  while (v >= 1000) {
    v /= 1000;
    i++;
  }
  const digits = v < 10 ? 2 : v < 100 ? 1 : 0;
  // 999,96K округляется до 1000K: это уже 1M
  if (Number(v.toFixed(digits)) >= 1000) {
    v /= 1000;
    i++;
  }
  if (i > MAX_NAMED) {
    const e = Math.floor(Math.log10(n));
    return `${trim(n / 10 ** e, 2)}e${e}`;
  }
  return trim(v, v < 10 ? 2 : v < 100 ? 1 : 0) + bigSuffix(i);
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
  | 'offcap'; // фоновая добыча копится ещё step часов

export interface ClickerItem {
  id: string;
  page: ClickerPage;
  icon: string;
  price: number;
  /** цена растёт в столько раз с каждой покупкой */
  growth: number;
  /** сколько раз можно купить (ядра «Расширение» поднимают предел у всех) */
  max: number;
  /** +к клику за уровень (страница «Клик») */
  click?: number;
  /** +в секунду за уровень (страница «Авто») */
  sec?: number;
  effect?: BoostEffect;
  step?: number;
}

export const CLICKER_ITEMS: readonly ClickerItem[] = [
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
  { id: 'infinity', page: 'auto', icon: '♾️', price: 1e33, growth: 1.2, max: 25, sec: 5e29 },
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
  // ---- Фон: добыча, пока игры нет ----
  { id: 'autopilot', page: 'offline', icon: '🛰️', price: 1e4, growth: 2.2, max: 15, effect: 'offeff', step: 0.05 },
  { id: 'battery', page: 'offline', icon: '🔌', price: 5e4, growth: 2.4, max: 15, effect: 'offcap', step: 4 },
];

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
  points: number;
  /** всего заработано за всё время (по нему из двух сохранений выбирается лучшее) */
  total: number;
  /** заработано с последнего перерождения */
  run: number;
  /** уровни улучшений четырёх страниц */
  levels: Record<string, number>;
  /** ядра перерождения: можно тратить, а все когда-либо полученные дают +1% к добыче */
  cores: number;
  coresTotal: number;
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
  return { points: 0, total: 0, run: 0, levels: {}, cores: 0, coresTotal: 0, coreLevels: {}, resets: 0, clicks: 0, savedAt: now };
}

const num = (v: unknown, fallback = 0) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(v, CLICKER_MAX) : fallback);

/** Сколько можно купить с учётом ядер «Расширение» */
export const maxLevel = (item: ClickerItem, s: Pick<ClickerState, 'coreLevels'>) => item.max + (s.coreLevels.c_cap ?? 0) * coreStep('c_cap');

const coreStep = (id: string) => coreItem(id)!.step;

/** Читает сохранение любой версии: старое (поле `owned`), битое, чужое — всегда возвращает целое состояние. */
export function normalizeClicker(raw: unknown, now = Date.now()): ClickerState {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const s = freshClicker(now);
  s.points = num(r.points);
  const legacy = (r.owned ?? r.levels) as Record<string, unknown> | undefined;
  const coreLv = r.coreLevels as Record<string, unknown> | undefined;
  for (const [id, v] of Object.entries(coreLv ?? {})) if (coreItem(id)) s.coreLevels[id] = Math.min(Math.floor(num(v)), coreItem(id)!.max);
  for (const item of CLICKER_ITEMS) {
    const lv = Math.floor(num(legacy?.[item.id]));
    if (lv > 0) s.levels[item.id] = Math.min(lv, maxLevel(item, s));
  }
  s.cores = Math.floor(num(r.cores));
  s.coresTotal = Math.max(Math.floor(num(r.coresTotal)), s.cores);
  s.resets = Math.floor(num(r.resets));
  s.clicks = Math.floor(num(r.clicks));
  s.savedAt = num(r.savedAt, now);
  // сохранения до «total»: заработанное ≈ очки на счету + цена купленного
  s.total = typeof r.total === 'number' && Number.isFinite(r.total) ? num(r.total) : Math.min(CLICKER_MAX, s.points + spentOn(s));
  s.run = typeof r.run === 'number' && Number.isFinite(r.run) ? Math.min(num(r.run), s.total) : s.total;
  if (typeof r.epoch === 'number' && Number.isFinite(r.epoch)) s.epoch = r.epoch;
  return s;
}

/** Сколько очков потрачено на купленное (без скидок: ориентир для старых сохранений) */
function spentOn(s: ClickerState): number {
  let sum = 0;
  for (const item of CLICKER_ITEMS) {
    const lv = s.levels[item.id] ?? 0;
    if (lv > 0) sum += (item.price * (item.growth ** lv - 1)) / (item.growth - 1);
  }
  return Math.min(sum, CLICKER_MAX);
}

// ---------- расчёт ----------

export interface ClickerStats {
  /** множитель всей добычи (усилители, ядра) */
  prodMult: number;
  clickMult: number;
  /** очков за нажатие без крита */
  perClick: number;
  critChance: number;
  critMult: number;
  /** добыча зданий в секунду */
  buildingsSec: number;
  /** автокликов в секунду и очков от них в секунду (с критами) */
  autoRate: number;
  autoSec: number;
  /** всего в секунду */
  perSec: number;
  /** цены умножаются на это */
  priceFactor: number;
  /** через сколько секунд в среднем может прилететь золотая звезда, и сколько секунд добычи она даёт */
  goldenEvery: number;
  goldenSecs: number;
  offEff: number;
  offCap: number;
  startPoints: number;
}

function boostSum(s: Pick<ClickerState, 'levels'>, effect: BoostEffect): number {
  let sum = 0;
  for (const item of CLICKER_ITEMS) if (item.effect === effect) sum += (s.levels[item.id] ?? 0) * item.step!;
  return sum;
}

export function clickerStats(s: ClickerState): ClickerStats {
  const cl = (id: string) => s.coreLevels[id] ?? 0;
  const coreBonus = 1 + CORE_BONUS * s.coresTotal;
  const prodMult = (1 + boostSum(s, 'power')) * coreBonus * coreItem('c_prod')!.step ** cl('c_prod');
  const clickMult = (1 + boostSum(s, 'clickpower')) * coreBonus * coreItem('c_click')!.step ** cl('c_click');
  let baseClick = 1;
  let baseSec = 0;
  for (const item of CLICKER_ITEMS) {
    const lv = s.levels[item.id] ?? 0;
    if (item.click) baseClick += lv * item.click;
    if (item.sec) baseSec += lv * item.sec;
  }
  const buildingsSec = Math.min(CLICKER_MAX, baseSec * prodMult);
  const perClick = Math.min(CLICKER_MAX, baseClick * clickMult + buildingsSec * boostSum(s, 'resonance'));
  const critChance = Math.min(0.6, boostSum(s, 'crit'));
  const critMult = 5 + boostSum(s, 'critpow');
  const autoRate = boostSum(s, 'auto');
  const avgClick = perClick * (1 + critChance * (critMult - 1));
  const autoSec = Math.min(CLICKER_MAX, autoRate * avgClick);
  const priceFactor = Math.max(0.3, 1 - boostSum(s, 'discount') - cl('c_discount') * coreItem('c_discount')!.step);
  return {
    prodMult,
    clickMult,
    perClick,
    critChance,
    critMult,
    buildingsSec,
    autoRate,
    autoSec,
    perSec: Math.min(CLICKER_MAX, buildingsSec + autoSec),
    priceFactor,
    goldenEvery: Math.max(5, 20 - boostSum(s, 'golden')),
    goldenSecs: 60 + boostSum(s, 'goldenboost'),
    offEff: Math.min(1, OFFLINE_BASE_EFF + boostSum(s, 'offeff') + cl('c_offline') * coreItem('c_offline')!.step),
    offCap: OFFLINE_BASE_CAP + boostSum(s, 'offcap') * 3600,
    startPoints: cl('c_start') ? 100 * 10 ** cl('c_start') : 0,
  };
}

/** Цена следующей покупки */
export const priceOf = (item: ClickerItem, owned: number, priceFactor: number) => Math.ceil(item.price * item.growth ** owned * priceFactor);

/** Цена `count` покупок подряд */
export function bulkPrice(item: ClickerItem, owned: number, count: number, priceFactor: number): number {
  if (count <= 0) return 0;
  const g = item.growth;
  return Math.ceil(((item.price * g ** owned * (g ** count - 1)) / (g - 1)) * priceFactor);
}

/** Сколько можно купить на `points`, не выходя за предел (не больше `want`) */
export function affordable(item: ClickerItem, owned: number, cap: number, points: number, priceFactor: number, want = Infinity): number {
  let n = 0;
  let left = points;
  for (let k = owned; k < cap && n < want; k++) {
    const p = priceOf(item, k, priceFactor);
    if (p > left) break;
    left -= p;
    n++;
  }
  return n;
}

/** Покупка `count` раз: новое состояние или null, если нельзя */
export function buyItem(s: ClickerState, id: string, count: number): ClickerState | null {
  const item = clickerItem(id);
  if (!item || count < 1) return null;
  const owned = s.levels[id] ?? 0;
  const room = maxLevel(item, s) - owned;
  const n = Math.min(count, room);
  if (n < 1) return null;
  const cost = bulkPrice(item, owned, n, clickerStats(s).priceFactor);
  if (cost > s.points) return null;
  return { ...s, points: s.points - cost, levels: { ...s.levels, [id]: owned + n } };
}

export const corePrice = (item: CoreItem, owned: number) => Math.ceil(item.price * item.growth ** owned);

export function buyCore(s: ClickerState, id: string): ClickerState | null {
  const item = coreItem(id);
  if (!item) return null;
  const owned = s.coreLevels[id] ?? 0;
  const price = corePrice(item, owned);
  if (owned >= item.max || price > s.cores) return null;
  return { ...s, cores: s.cores - price, coreLevels: { ...s.coreLevels, [id]: owned + 1 } };
}

/** Заработанное за забег → сколько ядер дало бы перерождение сейчас */
export const prestigeGain = (run: number) => (run < PRESTIGE_MIN ? 0 : Math.floor(Math.sqrt(run / PRESTIGE_MIN)));

/** Перерождение: очки и улучшения четырёх страниц сгорают, ядра и их покупки остаются. */
export function prestige(s: ClickerState, now = Date.now()): ClickerState | null {
  const gain = prestigeGain(s.run);
  if (gain < 1) return null;
  const next: ClickerState = { ...s, points: 0, run: 0, levels: {}, cores: s.cores + gain, coresTotal: s.coresTotal + gain, resets: s.resets + 1, savedAt: now };
  next.points = clickerStats(next).startPoints;
  return next;
}

/** Добавить заработанное (клик, секунда, золотая звезда) */
export function earn(s: ClickerState, amount: number): ClickerState {
  if (!(amount > 0)) return s;
  const a = Math.min(amount, CLICKER_MAX);
  return { ...s, points: Math.min(CLICKER_MAX, s.points + a), total: Math.min(CLICKER_MAX, s.total + a), run: Math.min(CLICKER_MAX, s.run + a) };
}

/**
 * Добыча, пока игры не было: время вдали (не больше предела) × добыча в секунду × КПД фона.
 * Золотых звёзд и крит-бонусов вдали нет, но автокликеры работают.
 */
export function offlineGain(s: ClickerState, now: number): { seconds: number; gained: number } {
  const st = clickerStats(s);
  const seconds = Math.min(st.offCap, Math.max(0, (now - s.savedAt) / 1000));
  return { seconds, gained: Math.floor(seconds * st.perSec * st.offEff) };
}
