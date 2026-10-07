import type { BloonKind, DamageType } from './types';

export interface BloonDef {
  kind: BloonKind;
  name: string;
  /** damage that pops this layer */
  hp: number;
  /** × the speed of a red bloon */
  speed: number;
  children: BloonKind[];
  color: string;
  /** collision radius */
  r: number;
  moab?: boolean;
  immune: DamageType[];
  /** order for «strong» targeting */
  rank: number;
}

/** speed of a red bloon, units per second */
export const RED_SPEED = 72;

const D = (
  kind: BloonKind,
  name: string,
  hp: number,
  speed: number,
  children: BloonKind[],
  color: string,
  r: number,
  rank: number,
  immune: DamageType[] = [],
  moab = false,
): BloonDef => ({ kind, name, hp, speed, children, color, r, rank, immune, moab });

export const BLOONS: Record<BloonKind, BloonDef> = {
  red: D('red', 'Красный', 1, 1, [], '#e8352e', 10, 1),
  blue: D('blue', 'Синий', 1, 1.4, ['red'], '#2f8cf0', 10.5, 2),
  green: D('green', 'Зелёный', 1, 1.8, ['blue'], '#4cbf2a', 11, 3),
  yellow: D('yellow', 'Жёлтый', 1, 3.2, ['green'], '#ffd51e', 11.5, 4),
  pink: D('pink', 'Розовый', 1, 3.5, ['yellow'], '#ff6fae', 12, 5),
  black: D('black', 'Чёрный', 1, 1.8, ['pink', 'pink'], '#222226', 8, 6, ['explosion']),
  white: D('white', 'Белый', 1, 2, ['pink', 'pink'], '#f4f6f8', 8, 6, ['cold']),
  purple: D('purple', 'Фиолетовый', 1, 3, ['pink', 'pink'], '#9c3fe0', 11.5, 6, ['energy', 'fire', 'magic', 'plasma']),
  zebra: D('zebra', 'Зебра', 1, 1.8, ['black', 'white'], '#f4f6f8', 12, 7, ['explosion', 'cold']),
  lead: D('lead', 'Свинцовый', 1, 1, ['black', 'black'], '#7a8190', 12, 7, ['sharp', 'cold']),
  rainbow: D('rainbow', 'Радужный', 1, 2.2, ['zebra', 'zebra'], '#ff8a2a', 12.5, 8),
  ceramic: D('ceramic', 'Керамический', 10, 2.5, ['rainbow', 'rainbow'], '#b8743c', 13, 9),
  moab: D('moab', 'М.О.А.Б.', 200, 1, ['ceramic', 'ceramic', 'ceramic', 'ceramic'], '#2f74d0', 26, 10, [], true),
  bfb: D('bfb', 'Б.Ф.Б.', 700, 0.25, ['moab', 'moab', 'moab', 'moab'], '#d23a3a', 32, 11, [], true),
  zomg: D('zomg', 'З.О.М.Г.', 4000, 0.18, ['bfb', 'bfb', 'bfb', 'bfb'], '#3cbf4a', 40, 12, [], true),
  ddt: D('ddt', 'Д.Д.Т.', 400, 2.64, ['ceramic', 'ceramic', 'ceramic', 'ceramic'], '#3a3f48', 26, 11, ['sharp', 'explosion', 'cold'], true),
  bad: D('bad', 'Б.А.Д.', 20000, 0.18, ['zomg', 'zomg', 'ddt', 'ddt', 'ddt'], '#7b2fbe', 48, 13, [], true),
  boss: D('boss', 'Блунариус', 20000, 0.14, [], '#5a2a8a', 58, 14, [], true),
};

/** bosses ignore stuns, freezing, glue, knockback and hooks, as the B.A.D. does */
export const isBoss = (k: BloonKind) => k === 'bad' || k === 'boss';

export const BLOON_ORDER: BloonKind[] = ['red', 'blue', 'green', 'yellow', 'pink', 'black', 'white', 'purple', 'zebra', 'lead', 'rainbow', 'ceramic', 'moab', 'bfb', 'zomg', 'ddt', 'bad'];

export const isMoab = (k: BloonKind) => BLOONS[k].moab === true;

/** fortified lead and ceramic take twice the damage, as do fortified blimps */
export function layerHp(kind: BloonKind, fort: boolean, moabMul: number): number {
  const d = BLOONS[kind];
  let hp = d.hp;
  if (fort && (kind === 'lead' || kind === 'ceramic' || d.moab)) hp = kind === 'lead' ? 4 : hp * 2;
  if (d.moab) hp = Math.round(hp * moabMul);
  return hp;
}

export function immuneTo(kind: BloonKind, type: DamageType): boolean {
  return type !== 'normal' && BLOONS[kind].immune.includes(type);
}

const rbeCache = new Map<string, number>();

/** «red bloon equivalent»: how many lives the bloon takes if it gets through, children included */
export function rbe(kind: BloonKind, fort: boolean, moabMul: number): number {
  const key = `${kind}:${fort ? 1 : 0}:${moabMul}`;
  const hit = rbeCache.get(key);
  if (hit !== undefined) return hit;
  let n = layerHp(kind, fort, moabMul);
  for (const c of BLOONS[kind].children) n += rbe(c, fort && isMoab(kind), moabMul);
  rbeCache.set(key, n);
  return n;
}

/** what is regrown into: the parent in the plain chain red → … → ceramic */
export const REGROW_PARENT: Partial<Record<BloonKind, BloonKind>> = {
  red: 'blue',
  blue: 'green',
  green: 'yellow',
  yellow: 'pink',
  pink: 'black',
  black: 'zebra',
  white: 'zebra',
  purple: 'rainbow',
  zebra: 'rainbow',
  lead: 'rainbow',
  rainbow: 'ceramic',
};

/** the colour used for little pieces when a bloon pops */
export function popColor(kind: BloonKind): string {
  return BLOONS[kind].color;
}
