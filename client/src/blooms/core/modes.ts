import { seeded } from './geom';
import { MAPS } from './maps';
import type { Difficulty, ModeDef } from './types';

/** Difficulties and their modes, as in the original: each finished one gives a medal on the map. */
export const MODES: ModeDef[] = [
  { id: 'easy', name: 'Стандарт', desc: '40 раундов, 200 жизней, всё дешевле', difficulty: 'easy', startRound: 1, endRound: 40, cash: 850, lives: 200, costMul: 0.85, reward: 60 },
  { id: 'primary', name: 'Только основные', desc: 'Только основные обезьяны: дротики, бумеранги, бомбы, гвозди, лёд и клей', difficulty: 'easy', startRound: 1, endRound: 40, cash: 850, lives: 200, costMul: 0.85, cats: ['primary', 'hero'], reward: 75 },
  { id: 'deflation', name: 'Дефляция', desc: 'Раунды 31–60, $20 000 на старте и ни монеты больше', difficulty: 'easy', startRound: 31, endRound: 60, cash: 20000, lives: 200, costMul: 0.85, noIncome: true, reward: 80 },
  { id: 'medium', name: 'Стандарт', desc: '60 раундов, 150 жизней', difficulty: 'medium', startRound: 1, endRound: 60, cash: 750, lives: 150, costMul: 1, reward: 100 },
  { id: 'military', name: 'Только военные', desc: 'Снайперы, подлодки, корабли, самолёты, вертолёты, миномёты и пулемётчики', difficulty: 'medium', startRound: 1, endRound: 60, cash: 750, lives: 150, costMul: 1, cats: ['military', 'hero'], reward: 120 },
  { id: 'apopalypse', name: 'Апоп-калипсис', desc: 'Раунды идут один за другим без остановки', difficulty: 'medium', startRound: 1, endRound: 60, cash: 750, lives: 150, costMul: 1, apopalypse: true, reward: 130 },
  { id: 'reverse', name: 'Наоборот', desc: 'Шарики идут по дороге в обратную сторону', difficulty: 'medium', startRound: 1, endRound: 60, cash: 750, lives: 150, costMul: 1, reverse: true, reward: 120 },
  { id: 'hard', name: 'Стандарт', desc: '80 раундов, 100 жизней, всё дороже', difficulty: 'hard', startRound: 3, endRound: 80, cash: 650, lives: 100, costMul: 1.08, reward: 150 },
  { id: 'magic', name: 'Только магия', desc: 'Волшебники, супер-обезьяны, ниндзя, алхимики и друиды', difficulty: 'hard', startRound: 3, endRound: 80, cash: 650, lives: 100, costMul: 1.08, cats: ['magic', 'hero'], reward: 180 },
  { id: 'doublemoab', name: 'Двойная броня', desc: 'У дирижаблей вдвое больше прочности', difficulty: 'hard', startRound: 3, endRound: 80, cash: 650, lives: 100, costMul: 1.08, moabHp: 2, reward: 180 },
  { id: 'halfcash', name: 'Полцены', desc: 'Вдвое меньше денег за всё', difficulty: 'hard', startRound: 3, endRound: 80, cash: 650, lives: 100, costMul: 1.08, cashMul: 0.5, reward: 200 },
  { id: 'fortified', name: 'Укреплённые', desc: 'Свинцовые, керамические и дирижабли приходят укреплёнными', difficulty: 'hard', startRound: 3, endRound: 80, cash: 650, lives: 100, costMul: 1.08, fortified: true, reward: 200 },
  { id: 'impoppable', name: 'Нелопаемый', desc: 'Раунды 6–100, одна жизнь, всё на 20% дороже', difficulty: 'impoppable', startRound: 6, endRound: 100, cash: 650, lives: 1, costMul: 1.2, reward: 280 },
  {
    id: 'chimps',
    name: 'C.H.I.M.P.S.',
    desc: 'Раунды 6–100, одна жизнь. Нельзя продавать, нет усилений, нет денег за раунд и с ферм',
    difficulty: 'impoppable',
    startRound: 6,
    endRound: 100,
    cash: 650,
    lives: 1,
    costMul: 1.2,
    chimps: true,
    reward: 400,
  },
];

export const BOSS_MODE: ModeDef = {
  id: 'boss',
  name: 'Битва с боссом',
  desc: 'Блунариус приходит в 40 раунде и возвращается сильнее в 60. По пути он выпускает шарики',
  difficulty: 'medium',
  startRound: 1,
  endRound: 60,
  cash: 750,
  lives: 150,
  costMul: 1,
  boss: [40, 60],
  reward: 400,
};

export const SANDBOX: ModeDef = {
  id: 'sandbox',
  name: 'Песочница',
  desc: 'Все обезьяны и улучшения, бесконечные деньги и жизни, шарики по кнопке',
  difficulty: 'easy',
  startRound: 1,
  endRound: 9999,
  cash: 1_000_000_000,
  lives: 1_000_000_000,
  costMul: 1,
  sandbox: true,
  reward: 0,
};

export const modeById = (id: string): ModeDef =>
  id === 'sandbox' ? SANDBOX : id === 'boss' ? BOSS_MODE : id.startsWith('daily:') ? dailyMode(id.slice(6)) : (MODES.find((m) => m.id === id) ?? MODES[0]!);

const ALL_TOWERS = ['dart', 'boomerang', 'bomb', 'tack', 'ice', 'glue', 'sniper', 'sub', 'boat', 'ace', 'heli', 'mortar', 'dartling', 'wizard', 'super', 'ninja', 'alch', 'druid', 'farm', 'spike', 'village', 'engineer'];
const daily = new Map<string, ModeDef>();

/** today's date as the challenge knows it (the player's own time zone) */
export function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * The challenge of a day: the same for everybody on that date. A map, a stretch of rounds, a handful
 * of towers (always something for lead and for camo) and maybe a twist.
 */
export function dailyMode(date: string): ModeDef {
  const hit = daily.get(date);
  if (hit) return hit;
  let seed = 0;
  for (const ch of date) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
  const r = seeded(seed || 1);
  const pick = <T,>(a: readonly T[]): T => a[Math.floor(r() * a.length)]!;
  const difficulty = pick(['easy', 'medium', 'medium', 'hard'] as const);
  const map = pick(MAPS.filter((m) => m.water.length || m.tier !== 'expert' || difficulty !== 'hard')).id;
  const startRound = pick([1, 5, 10, 15, 20, 25, 30]);
  const endRound = Math.min(100, startRound + 15 + Math.floor(r() * 16));
  const cash = Math.round((650 + startRound * startRound * 9 + startRound * 100) / 50) * 50;
  const towers = new Set<string>();
  towers.add(pick(['bomb', 'mortar', 'wizard', 'alch']));
  towers.add(pick(['ninja', 'sniper', 'dart', 'wizard']));
  while (towers.size < 6 + Math.floor(r() * 4)) towers.add(pick(ALL_TOWERS));
  const twist = pick(['', '', 'fortified', 'moabHp', 'fast', 'halfcash'] as const);
  const lives = difficulty === 'easy' ? 200 : difficulty === 'medium' ? 150 : 100;
  const names: Record<string, string> = { '': '', fortified: ' · укреплённые', moabHp: ' · прочные дирижабли', fast: ' · быстрые шарики', halfcash: ' · меньше денег' };
  const mode: ModeDef = {
    id: `daily:${date}`,
    name: 'Вызов дня',
    desc: `Раунды ${startRound}–${endRound}, $${cash.toLocaleString('ru-RU')}${names[twist]}`,
    difficulty,
    startRound,
    endRound,
    cash,
    lives,
    costMul: difficulty === 'easy' ? 0.85 : difficulty === 'medium' ? 1 : 1.08,
    towers: [...towers],
    map,
    fortified: twist === 'fortified' || undefined,
    moabHp: twist === 'moabHp' ? 1.5 : undefined,
    bloonSpeed: twist === 'fast' ? 1.15 : undefined,
    cashMul: twist === 'halfcash' ? 0.7 : undefined,
    reward: difficulty === 'hard' ? 250 : difficulty === 'medium' ? 180 : 130,
  };
  daily.set(date, mode);
  return mode;
}

export const DIFFICULTIES: { id: Difficulty; name: string; color: string }[] = [
  { id: 'easy', name: 'Лёгкий', color: '#4cbf2a' },
  { id: 'medium', name: 'Средний', color: '#2f8cf0' },
  { id: 'hard', name: 'Сложный', color: '#e8352e' },
  { id: 'impoppable', name: 'Нелопаемый', color: '#9c3fe0' },
];

/** prices are rounded to $5, as in the original */
export const priceOf = (base: number, mul: number) => Math.max(5, Math.round((base * mul) / 5) * 5);

/** cash for one pop: less and less in the late rounds */
export function popCash(round: number): number {
  if (round <= 50) return 1;
  if (round <= 60) return 0.5;
  if (round <= 85) return 0.2;
  if (round <= 100) return 0.1;
  if (round <= 120) return 0.05;
  return 0.02;
}

/** cash at the end of a round */
export const roundBonus = (round: number) => 150 + 2 * Math.min(round, 100);
