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

export const modeById = (id: string): ModeDef => (id === 'sandbox' ? SANDBOX : (MODES.find((m) => m.id === id) ?? MODES[0]!));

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
