import type { Category, TowerStats } from './types';

/**
 * Monkey knowledge: small permanent perks, one point for every player level. They do not work in
 * C.H.I.M.P.S. and in the sandbox, as in the original.
 */
export interface Perk {
  id: string;
  name: string;
  desc: string;
  icon: string;
  branch: 'primary' | 'military' | 'magic' | 'support' | 'heroes' | 'powers';
  /** opens after this one */
  needs?: string;
}

export const PERKS: Perk[] = [
  { id: 'cash1', name: 'Стартовый капитал', desc: '+$100 в начале игры', icon: '💵', branch: 'powers' },
  { id: 'cash2', name: 'Богатый старт', desc: 'Ещё +$200 в начале игры', icon: '💰', branch: 'powers', needs: 'cash1' },
  { id: 'lives', name: 'Запас жизней', desc: '+10 жизней в начале игры', icon: '❤️', branch: 'powers' },
  { id: 'income', name: 'Премия за раунд', desc: '+10% денег в конце раунда', icon: '🏦', branch: 'powers', needs: 'cash1' },
  { id: 'abilities', name: 'Быстрые способности', desc: 'Способности перезаряжаются на 10% быстрее', icon: '⏱️', branch: 'powers', needs: 'lives' },
  { id: 'dart', name: 'Острые дротики', desc: 'Обезьяна с дротиками: +1 к пробиванию', icon: '🎯', branch: 'primary' },
  { id: 'tack', name: 'Длинные гвозди', desc: 'Гвоздомёт: +10% к дальности', icon: '📌', branch: 'primary' },
  { id: 'bomb', name: 'Мощные бомбы', desc: 'Бомбомёт: взрыв на 15% шире', icon: '💣', branch: 'primary', needs: 'dart' },
  { id: 'ice', name: 'Вечный холод', desc: 'Ледяная обезьяна: заморозка на 20% дольше', icon: '❄️', branch: 'primary', needs: 'tack' },
  { id: 'primaryDisc', name: 'Скидка на основных', desc: 'Основные обезьяны и их улучшения на 5% дешевле', icon: '🏷️', branch: 'primary', needs: 'bomb' },
  { id: 'sniper', name: 'Опытный снайпер', desc: 'Снайпер: +1 урона', icon: '🔭', branch: 'military' },
  { id: 'sub', name: 'Глубоководье', desc: 'Подлодка и буканьер: +15 к дальности', icon: '⚓', branch: 'military' },
  { id: 'heli', name: 'Быстрые винты', desc: 'Вертолёт и ас летают на 20% быстрее', icon: '🚁', branch: 'military', needs: 'sniper' },
  { id: 'militaryDisc', name: 'Скидка на военных', desc: 'Военные обезьяны и их улучшения на 5% дешевле', icon: '🏷️', branch: 'military', needs: 'sub' },
  { id: 'wizard', name: 'Мудрость', desc: 'Волшебник: +1 к пробиванию', icon: '🧙', branch: 'magic' },
  { id: 'ninja', name: 'Острые сюрикены', desc: 'Ниндзя: +1 к пробиванию', icon: '🥷', branch: 'magic' },
  { id: 'super', name: 'Супер-сила', desc: 'Супер-обезьяна: +10 к дальности', icon: '🦸', branch: 'magic', needs: 'wizard' },
  { id: 'magicDisc', name: 'Скидка на магию', desc: 'Магические обезьяны и их улучшения на 5% дешевле', icon: '🏷️', branch: 'magic', needs: 'ninja' },
  { id: 'farm', name: 'Сочные бананы', desc: 'Бананы на 10% дороже', icon: '🍌', branch: 'support' },
  { id: 'village', name: 'Большая деревня', desc: 'Деревня и алхимик действуют на 10% шире', icon: '🛖', branch: 'support' },
  { id: 'engineer', name: 'Быстрые турели', desc: 'Турели инженера появляются на 20% чаще', icon: '👷', branch: 'support', needs: 'farm' },
  { id: 'supportDisc', name: 'Скидка на поддержку', desc: 'Обезьяны поддержки и их улучшения на 5% дешевле', icon: '🏷️', branch: 'support', needs: 'village' },
  { id: 'heroXp', name: 'Опытные герои', desc: 'Герои получают на 25% больше опыта', icon: '⭐', branch: 'heroes' },
  { id: 'heroStart', name: 'Ранний старт', desc: 'Герой начинает с 3-го уровня', icon: '🚀', branch: 'heroes', needs: 'heroXp' },
];

export const BRANCHES: { id: Perk['branch']; name: string }[] = [
  { id: 'powers', name: 'Общие' },
  { id: 'primary', name: 'Основные' },
  { id: 'military', name: 'Военные' },
  { id: 'magic', name: 'Магия' },
  { id: 'support', name: 'Поддержка' },
  { id: 'heroes', name: 'Герои' },
];

/** price × this for a tower of the category and its upgrades */
export function perkCostMul(perks: Set<string>, cat: Category): number {
  return perks.has(`${cat}Disc`) ? 0.95 : 1;
}

/** what the perks change in a tower */
export function perkStats(perks: Set<string>, id: string, s: TowerStats) {
  if (!perks.size) return;
  const main = s.attacks[0];
  if (id === 'dart' && perks.has('dart') && main) main.proj.pierce += 1;
  if (id === 'tack' && perks.has('tack')) {
    s.range *= 1.1;
    for (const a of s.attacks) if (a.mode === 'pulse' && a.range) a.range *= 1.1;
    if (main) main.proj.life *= 1.1;
  }
  if (id === 'bomb' && perks.has('bomb')) for (const a of s.attacks) if (a.proj.blast) a.proj.blast = { ...a.proj.blast, radius: a.proj.blast.radius * 1.15 };
  if (id === 'ice' && perks.has('ice'))
    for (const a of s.attacks) {
      const fx = a.proj.fx ?? a.proj.blast?.fx;
      if (fx?.freeze) fx.freeze = { ...fx.freeze, dur: fx.freeze.dur * 1.2 };
    }
  if (id === 'sniper' && perks.has('sniper') && main) main.proj.damage += 1;
  if ((id === 'sub' || id === 'boat') && perks.has('sub')) s.range += 15;
  if ((id === 'heli' || id === 'ace') && perks.has('heli')) s.flySpeed = (s.flySpeed ?? 220) * 1.2;
  if (id === 'wizard' && perks.has('wizard') && main) main.proj.pierce += 1;
  if (id === 'ninja' && perks.has('ninja') && main) main.proj.pierce += 1;
  if (id === 'super' && perks.has('super')) s.range += 10;
  if ((id === 'village' || id === 'alch') && perks.has('village') && s.aura && s.aura.range < 1000) s.aura = { ...s.aura, range: s.aura.range * 1.1 };
  if (id === 'engineer' && perks.has('engineer') && s.sentry) s.sentry = { ...s.sentry, every: s.sentry.every * 0.8 };
}
