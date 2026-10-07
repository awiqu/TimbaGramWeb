import { A, B, P } from './build';
import type { TowerStats } from './types';

/**
 * Paragons: the sixth tier. When a monkey of one kind has the fifth tier on every path (on different
 * towers), all monkeys of that kind merge into one paragon. Its degree, 1–100, grows with the cash that
 * went into the monkeys it swallowed; the degree makes every attack stronger.
 */
export interface ParagonDef {
  name: string;
  desc: string;
  cost: number;
  stats: () => TowerStats;
}

export const PARAGONS: Record<string, ParagonDef> = {
  dart: {
    name: 'Апекс-мастер плазмы',
    desc: 'Три потока плазменных дротиков, прошивающих всё',
    cost: 120000,
    stats: () => ({
      range: 260,
      camo: true,
      scale: 1.3,
      attacks: [A('plasma', 'aim', 0.03, P('plasma', { damage: 10, pierce: 20, speed: 1400, life: 0.5, type: 'normal', bonus: { moab: 20, boss: 20 } }), { count: 3, spread: 7 })],
    }),
  },
  boomerang: {
    name: 'Повелитель глеф',
    desc: 'Вихрь глеф вокруг и глефы, скачущие по всей карте',
    cost: 300000,
    stats: () => ({
      range: 220,
      camo: true,
      scale: 1.3,
      attacks: [
        A('orbit', 'pulse', 0.08, P('glaive', { damage: 25, pierce: 120, type: 'normal', bonus: { moab: 30 } }), { range: 110 }),
        A('glaive', 'aim', 0.15, P('glaive', { damage: 40, pierce: 300, speed: 900, life: 1.6, bounce: 60, type: 'normal', bonus: { moab: 60 } })),
      ],
    }),
  },
  ninja: {
    name: 'Вознёсшаяся тень',
    desc: 'Тучи самонаводящихся сюрикенов, бомбы и оглушение',
    cost: 450000,
    stats: () => ({
      range: 240,
      camo: true,
      scale: 1.3,
      attacks: [
        A('shuriken', 'aim', 0.05, P('shuriken', { damage: 30, pierce: 15, speed: 1000, life: 0.8, homing: 12, type: 'normal' }), { count: 6, spread: 12 }),
        A('sticky', 'aim', 1, P('bomb', { damage: 0, speed: 700, life: 1, blast: B(40, 5000, 3, { type: 'normal' }) }), { moabOnly: true, target: 'strong', range: Infinity }),
        A('flash', 'aim', 1.5, P('bomb', { damage: 0, speed: 700, life: 0.6, blast: B(70, 50, 200, { type: 'normal', look: 'smoke', fx: { stun: { dur: 2, moab: true } } }) })),
      ],
    }),
  },
  wizard: {
    name: 'Магус Перфектус',
    desc: 'Вся магия разом: сгустки, огонь, молнии и стены пламени',
    cost: 400000,
    stats: () => ({
      range: 250,
      camo: true,
      scale: 1.3,
      attacks: [
        A('bolt', 'aim', 0.08, P('bolt', { damage: 100, pierce: 50, speed: 900, life: 0.8, homing: 12, type: 'normal', color: '#ffd84d' })),
        A('lightning', 'chain', 0.5, P('bolt', { damage: 60, pierce: 40, type: 'normal', color: '#e8e0ff' })),
        A('fireball', 'aim', 0.6, P('fireball', { damage: 0, speed: 600, life: 0.8, blast: B(70, 200, 80, { type: 'normal', look: 'fire', bonus: { moab: 500 } }) })),
        A('wall', 'zone', 2, P('fireball'), { range: Infinity, zone: { radius: 50, dur: 6, tick: 0.1, damage: 40, pierce: 40, type: 'normal', look: 'fire' } }),
      ],
    }),
  },
  ace: {
    name: 'Голиаф-дредноут',
    desc: 'Летающая крепость: шквал дротиков и ракеты по дирижаблям',
    cost: 450000,
    stats: () => ({
      range: 260,
      camo: true,
      fly: 'ace',
      flySpeed: 220,
      scale: 1.5,
      attacks: [
        A('darts', 'radial', 0.12, P('dart', { damage: 30, pierce: 20, speed: 900, life: 0.6, type: 'normal' }), { count: 24, free: true }),
        A('missiles', 'aim', 0.25, P('missile', { damage: 0, speed: 800, life: 1.5, homing: 10, blast: B(60, 600, 30, { bonus: { moab: 1500 } }) }), { range: Infinity, target: 'strong', count: 2, spread: 20 }),
      ],
    }),
  },
  boat: {
    name: 'Наварх морей',
    desc: 'Флот с пушками и самолётами, огромный доход',
    cost: 550000,
    stats: () => ({
      range: 320,
      camo: true,
      scale: 1.4,
      income: { bananas: 0, value: 0, perRound: 10000 },
      attacks: [
        A('cannons', 'aim', 0.2, P('cannon', { damage: 0, speed: 900, life: 0.6, blast: B(60, 300, 60, { type: 'normal', bonus: { moab: 300 } }) }), { count: 4, spread: 10 }),
        A('planes', 'radial', 0.15, P('dart', { damage: 25, pierce: 15, speed: 900, life: 0.6, type: 'normal' }), { count: 16, free: true, range: 320 }),
      ],
    }),
  },
  engineer: {
    name: 'Мастер-строитель',
    desc: 'Армия плазменных турелей и шквал гвоздей',
    cost: 550000,
    stats: () => ({
      range: 260,
      camo: true,
      scale: 1.3,
      sentry: { every: 0.6, life: 25, tier: 3 },
      attacks: [A('nails', 'aim', 0.04, P('nail', { damage: 50, pierce: 30, speed: 1200, life: 0.4, type: 'normal', bonus: { moab: 50 } }), { count: 2, spread: 8 })],
    }),
  },
};

/** the degree from the cash spent on the merged monkeys: $500 000 more than the three fifth tiers is degree 100 */
export function paragonDegree(extraInvested: number): number {
  return Math.max(1, Math.min(100, 1 + Math.floor(extraInvested / 5000)));
}

/** the degree makes each attack stronger: at 100, ×3 damage, +100 pierce, 40% faster */
export function paragonStats(id: string, degree: number): TowerStats | null {
  const def = PARAGONS[id];
  if (!def) return null;
  const s = def.stats();
  for (const a of s.attacks) {
    a.rate *= 1 - degree / 250;
    a.proj.damage *= 1 + degree / 50;
    a.proj.pierce += degree;
    if (a.proj.blast) a.proj.blast = { ...a.proj.blast, damage: a.proj.blast.damage * (1 + degree / 50), pierce: a.proj.blast.pierce + degree };
    if (a.zone) a.zone = { ...a.zone, damage: a.zone.damage * (1 + degree / 50) };
  }
  return s;
}
