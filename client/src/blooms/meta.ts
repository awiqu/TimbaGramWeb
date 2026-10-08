import { MAPS } from './core/maps';
import { MODES } from './core/modes';
import { HEROES } from './core/heroes';
import type { Difficulty } from './core/types';

/** Powers: bought with monkey money between games, used in a game (not in C.H.I.M.P.S.). */
export interface PowerDef {
  id: string;
  name: string;
  desc: string;
  icon: string;
  price: number;
  /** goes on the track: the player taps where */
  place?: boolean;
}

export const POWERS: PowerDef[] = [
  { id: 'spikes', name: 'Дорожные шипы', desc: 'Кучка из 20 шипов на дороге, лопает любые шарики', icon: '📍', price: 30, place: true },
  { id: 'glue', name: 'Клеевая ловушка', desc: 'Приклеивает 300 шариков, проходящих по ней', icon: '🫙', price: 30, place: true },
  { id: 'camo', name: 'Ловушка камуфляжа', desc: 'Снимает камуфляж с 500 шариков', icon: '🔍', price: 40, place: true },
  { id: 'mine', name: 'Мина для МОАБов', desc: '1000 урона первому дирижаблю', icon: '💣', price: 60, place: true },
  { id: 'boost', name: 'Ускорение', desc: 'Все обезьяны атакуют вдвое быстрее 15 секунд', icon: '⚡', price: 50 },
  { id: 'cashDrop', name: 'Мешок денег', desc: '+$1000 прямо сейчас', icon: '💰', price: 60 },
  { id: 'freeze', name: 'Ледниковый период', desc: 'Замораживает все шарики на экране', icon: '🧊', price: 60 },
  { id: 'lives', name: 'Сердечки', desc: '+25 жизней', icon: '❤️', price: 40 },
  { id: 'storm', name: 'Шторм супер-обезьян', desc: '1000 урона по всем шарикам на экране', icon: '🌩️', price: 120 },
];

export const DIFF_XP: Record<Difficulty, number> = { easy: 1, medium: 1.1, hard: 1.2, impoppable: 1.4 };

/** experience for a finished round */
export const roundXp = (round: number, d: Difficulty) => Math.round((10 + 4 * round) * DIFF_XP[d]);

/** total experience to reach a player level */
export const xpForLevel = (level: number) => Math.round(200 * Math.max(0, level - 1) ** 1.6);

export function playerLevel(xp: number): number {
  let l = 1;
  while (xpForLevel(l + 1) <= xp) l++;
  return l;
}

export interface AchProgress {
  pops: number;
  wins: number;
  medals: Record<string, number>;
  tier5: Record<string, number>;
  heroes: Record<string, number>;
  stats: Record<string, number>;
  level: number;
}

export interface AchDef {
  id: string;
  name: string;
  desc: string;
  icon: string;
  reward: number;
  done: (p: AchProgress) => boolean;
  /** how far along a counting achievement is: [now, goal] */
  count?: (p: AchProgress) => [number, number];
}

/** an achievement for reaching a number: done and its progress come from one place */
const atLeast = (of: (p: AchProgress) => number, goal: number) => ({
  done: (p: AchProgress) => of(p) >= goal,
  count: (p: AchProgress): [number, number] => [Math.min(of(p), goal), goal],
});

/** medals of drawn maps do not count: a short track drawn for the purpose would give them away */
const medalCount = (p: AchProgress) => Object.keys(p.medals).filter((k) => MAPS.some((m) => k.startsWith(`${m.id}:`))).length;
const wonDiff = (p: AchProgress, d: Difficulty) => MODES.some((m) => m.difficulty === d && Object.keys(p.medals).some((k) => k.endsWith(`:${m.id}`)));
const st = (p: AchProgress, k: string) => p.stats[k] ?? 0;

export const ACHIEVEMENTS: AchDef[] = [
  { id: 'pop1', name: 'Первый хлопок', desc: 'Лопнуть первый шарик', icon: '🎈', reward: 10, done: (p) => p.pops >= 1 },
  { id: 'pop1k', name: 'Разминка', desc: 'Лопнуть 1 000 шариков', icon: '💥', reward: 20, ...atLeast((p) => p.pops, 1000) },
  { id: 'pop10k', name: 'Хлопушка', desc: 'Лопнуть 10 000 шариков', icon: '🎆', reward: 50, ...atLeast((p) => p.pops, 10000) },
  { id: 'pop100k', name: 'Гроза шариков', desc: 'Лопнуть 100 000 шариков', icon: '⚡', reward: 100, ...atLeast((p) => p.pops, 100000) },
  { id: 'pop1m', name: 'Миллион хлопков', desc: 'Лопнуть 1 000 000 шариков', icon: '🏆', reward: 300, ...atLeast((p) => p.pops, 1000000) },
  { id: 'win1', name: 'Первая победа', desc: 'Пройти любую карту', icon: '🥉', reward: 50, done: (p) => p.wins >= 1 },
  { id: 'easy', name: 'Лёгкая прогулка', desc: 'Победить на лёгком уровне', icon: '🟢', reward: 30, done: (p) => wonDiff(p, 'easy') },
  { id: 'medium', name: 'Золотая середина', desc: 'Победить на среднем уровне', icon: '🔵', reward: 60, done: (p) => wonDiff(p, 'medium') },
  { id: 'hard', name: 'Без поблажек', desc: 'Победить на сложном уровне', icon: '🔴', reward: 100, done: (p) => wonDiff(p, 'hard') },
  { id: 'impoppable', name: 'Нелопаемый', desc: 'Победить на уровне «Нелопаемый»', icon: '🟣', reward: 200, done: (p) => Object.keys(p.medals).some((k) => k.endsWith(':impoppable')) },
  { id: 'chimps', name: 'C.H.I.M.P.S.', desc: 'Пройти режим C.H.I.M.P.S.', icon: '🐒', reward: 500, done: (p) => Object.keys(p.medals).some((k) => k.endsWith(':chimps')) },
  { id: 'apop', name: 'Конец света', desc: 'Пройти апоп-калипсис', icon: '☄️', reward: 150, done: (p) => Object.keys(p.medals).some((k) => k.endsWith(':apopalypse')) },
  { id: 'allmaps', name: 'Путешественник', desc: 'Победить на каждой карте', icon: '🗺️', reward: 300, ...atLeast((p) => MAPS.filter((m) => Object.keys(p.medals).some((k) => k.startsWith(`${m.id}:`))).length, MAPS.length) },
  { id: 'medals10', name: 'Коллекционер', desc: 'Собрать 10 медалей', icon: '🎖️', reward: 100, ...atLeast((p) => medalCount(p), 10) },
  { id: 'medals40', name: 'Иконостас', desc: 'Собрать 40 медалей', icon: '🏅', reward: 300, ...atLeast((p) => medalCount(p), 40) },
  { id: 'noleak', name: 'Ни одной утечки', desc: 'Пройти игру, не потеряв ни одной жизни', icon: '🛡️', reward: 100, ...atLeast((p) => st(p, 'perfect'), 1) },
  { id: 'tier5', name: 'Вершина мастерства', desc: 'Купить улучшение 5-го уровня', icon: '⭐', reward: 50, done: (p) => Object.keys(p.tier5).length >= 1 },
  { id: 'tier5x10', name: 'Пантеон', desc: 'Улучшения 5-го уровня у 10 разных обезьян', icon: '🌟', reward: 300, ...atLeast((p) => Object.keys(p.tier5).length, 10) },
  { id: 'moab', name: 'Сбить дирижабль', desc: 'Лопнуть М.О.А.Б.', icon: '🎈', reward: 30, ...atLeast((p) => st(p, 'moabs'), 1) },
  { id: 'moab100', name: 'Охотник на дирижабли', desc: 'Лопнуть 100 дирижаблей', icon: '🚀', reward: 100, ...atLeast((p) => st(p, 'moabs'), 100) },
  { id: 'bad', name: 'Б.А.Д. — это плохо', desc: 'Лопнуть Б.А.Д.', icon: '💀', reward: 200, ...atLeast((p) => st(p, 'bads'), 1) },
  { id: 'r120', name: 'Свободный полёт', desc: 'Дойти до 120 раунда', icon: '🕊️', reward: 150, ...atLeast((p) => st(p, 'bestRound'), 120) },
  { id: 'r200', name: 'Бесконечность', desc: 'Дойти до 200 раунда', icon: '♾️', reward: 500, ...atLeast((p) => st(p, 'bestRound'), 200) },
  { id: 'rich', name: 'Богач', desc: 'Заработать $100 000 за одну игру', icon: '💵', reward: 100, ...atLeast((p) => st(p, 'bestCash'), 100000) },
  { id: 'abilities', name: 'Тактик', desc: 'Использовать 100 способностей', icon: '🎯', reward: 50, ...atLeast((p) => st(p, 'abilities'), 100) },
  { id: 'builder', name: 'Строитель', desc: 'Поставить 500 обезьян', icon: '🏗️', reward: 100, ...atLeast((p) => st(p, 'towers'), 500) },
  { id: 'heroes', name: 'Все герои', desc: 'Открыть всех героев', icon: '🦸', reward: 200, ...atLeast((p) => HEROES.filter((h) => h.price === 0 || p.heroes[h.id]).length, HEROES.length) },
  { id: 'hero20', name: 'Легенда', desc: 'Прокачать героя до 20 уровня', icon: '👑', reward: 100, ...atLeast((p) => st(p, 'heroMax'), 20) },
  { id: 'lvl10', name: 'Опытный', desc: 'Достичь 10 уровня', icon: '🔟', reward: 50, ...atLeast((p) => p.level, 10) },
  { id: 'lvl30', name: 'Ветеран', desc: 'Достичь 30 уровня', icon: '🎗️', reward: 200, ...atLeast((p) => p.level, 30) },
  { id: 'sandbox', name: 'Песочница', desc: 'Поиграть в песочнице', icon: '🏖️', reward: 10, ...atLeast((p) => st(p, 'sandbox'), 1) },
  { id: 'powers', name: 'Сила денег', desc: 'Использовать 10 усилений', icon: '🔮', reward: 30, ...atLeast((p) => st(p, 'powers'), 10) },
  { id: 'daily1', name: 'Вызов принят', desc: 'Пройти вызов дня', icon: '📅', reward: 50, ...atLeast((p) => st(p, 'dailies'), 1) },
  { id: 'daily7', name: 'Неделя побед', desc: 'Пройти 7 вызовов дня', icon: '🗓️', reward: 200, ...atLeast((p) => st(p, 'dailies'), 7) },
  { id: 'knowledge', name: 'Учёная обезьяна', desc: 'Изучить 10 знаний', icon: '🧠', reward: 100, ...atLeast((p) => st(p, 'perks'), 10) },
  { id: 'paragon', name: 'Парагон', desc: 'Создать парагона', icon: '✦', reward: 300, ...atLeast((p) => st(p, 'paragons'), 1) },
  { id: 'creator', name: 'Архитектор', desc: 'Нарисовать свою карту', icon: '✏️', reward: 30, ...atLeast((p) => st(p, 'maps'), 1) },
  { id: 'boss', name: 'Цареубийца', desc: 'Победить Блунариуса', icon: '👑', reward: 200, ...atLeast((p) => st(p, 'bosses'), 1) },
];

export const medalKey = (map: string, mode: string) => `${map}:${mode}`;
