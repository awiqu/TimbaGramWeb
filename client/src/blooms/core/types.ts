/**
 * Blooms TD: a tower defence in the spirit of Bloons TD. The world is WORLD_W × WORLD_H units whatever the
 * screen; the simulation runs in fixed steps of 1/60 s and knows nothing about drawing or React.
 */

export const WORLD_W = 1000;
export const WORLD_H = 640;
export const STEP = 1 / 60;

/** what a hit is made of: some bloons shrug off some of them */
export type DamageType = 'sharp' | 'explosion' | 'cold' | 'energy' | 'fire' | 'magic' | 'plasma' | 'acid' | 'normal';

export type BloonKind =
  | 'red'
  | 'blue'
  | 'green'
  | 'yellow'
  | 'pink'
  | 'black'
  | 'white'
  | 'purple'
  | 'zebra'
  | 'lead'
  | 'rainbow'
  | 'ceramic'
  | 'moab'
  | 'bfb'
  | 'zomg'
  | 'ddt'
  | 'bad'
  /** the boss of the boss mode */
  | 'boss';

/** what a hit does besides damage */
export interface Effects {
  /** speed × factor for dur seconds; `moab` = works on blimps too */
  slow?: { factor: number; dur: number; moab?: boolean };
  /** stops the bloon */
  stun?: { dur: number; moab?: boolean };
  /** stops it too, but white, zebra and lead bloons are not frozen */
  freeze?: { dur: number; moab?: boolean };
  /** fire or acid: damage every `tick` seconds */
  burn?: { dmg: number; tick: number; dur: number };
  /** slows and may eat away layers */
  glue?: { factor: number; dur: number; dmg?: number; tick?: number; moab?: boolean };
  /** pushes the bloon back along the track */
  knock?: { dist: number; moab?: boolean; chance?: number };
  stripCamo?: boolean;
  stripRegrow?: boolean;
  stripFort?: boolean;
  /** extra cash per bloon popped by this hit */
  cash?: number;
  /** more damage from everything for dur seconds (crippled / brittle) */
  brittle?: { add: number; dur: number; moab?: boolean };
}

export interface Bonus {
  moab?: number;
  ceramic?: number;
  fort?: number;
  camo?: number;
  lead?: number;
  /** the B.A.D. */
  boss?: number;
  /** stunned or frozen bloons */
  stunned?: number;
}

export type ProjLook =
  | 'dart'
  | 'bigdart'
  | 'ball'
  | 'boomerang'
  | 'glaive'
  | 'bomb'
  | 'missile'
  | 'tack'
  | 'blade'
  | 'fireball'
  | 'ice'
  | 'glue'
  | 'bullet'
  | 'shuriken'
  | 'bolt'
  | 'laser'
  | 'plasma'
  | 'sun'
  | 'thorn'
  | 'nail'
  | 'potion'
  | 'spike'
  | 'arrow'
  | 'banana'
  | 'cannon'
  | 'torpedo'
  | 'star'
  | 'feather'
  | 'hook'
  | 'tornado';

export type BlastLook = 'boom' | 'fire' | 'ice' | 'plasma' | 'acid' | 'shock' | 'glue' | 'sun' | 'smoke';

export interface BlastSpec {
  radius: number;
  damage: number;
  pierce: number;
  type: DamageType;
  bonus?: Bonus;
  fx?: Effects;
  look?: BlastLook;
}

export interface ProjSpec {
  look: ProjLook;
  damage: number;
  pierce: number;
  /** units per second */
  speed: number;
  /** seconds */
  life: number;
  /** collision radius */
  size: number;
  type: DamageType;
  bonus?: Bonus;
  fx?: Effects;
  /** explodes on the first hit: the explosion does the popping */
  blast?: BlastSpec;
  /** thrown around on the first hit */
  frags?: { count: number; spec: ProjSpec };
  /** turn rate, radians per second: the projectile chases bloons */
  homing?: number;
  /** flies a loop and comes back */
  boomer?: boolean;
  /** jumps to the next bloon after a hit */
  bounce?: number;
  /** stays where it lands (spikes, caltrops): `life` is how long it lies there */
  stay?: boolean;
  /** every n-th shot (or with this chance) hits much harder */
  crit?: { every?: number; chance?: number; mult: number };
  /** drawing scale */
  scale?: number;
  color?: string;
}

/** a patch of the track that hurts what goes through it (wall of fire, tar, glue puddle) */
export interface ZoneSpec {
  radius: number;
  dur: number;
  tick: number;
  damage: number;
  pierce: number;
  type: DamageType;
  bonus?: Bonus;
  fx?: Effects;
  look: 'fire' | 'tar' | 'glue' | 'ice' | 'acid' | 'thorns' | 'plasma';
}

export type AttackMode =
  /** projectiles at the target */
  | 'aim'
  /** projectiles evenly all around (tack shooter, ace) */
  | 'radial'
  /** instant hit (sniper); `bounce` hits more bloons near it */
  | 'hit'
  /** everything in range at once (ice, inferno ring) */
  | 'pulse'
  /** lies on the track in range (spike factory) */
  | 'spikes'
  /** a shell lands where the target was after `delay` */
  | 'mortar'
  /** lightning: the target, then the nearest ones */
  | 'chain'
  /** a ray to the target and beyond: every bloon on the line */
  | 'beam'
  /** a burning patch on the track */
  | 'zone';

export type TargetMode = 'first' | 'last' | 'close' | 'strong';

export interface AttackSpec {
  id: string;
  mode: AttackMode;
  /** seconds between attacks */
  rate: number;
  proj: ProjSpec;
  count?: number;
  /** degrees between neighbouring projectiles of one shot */
  spread?: number;
  /** own range; Infinity = the whole map */
  range?: number;
  /** only blimps */
  moabOnly?: boolean;
  /** a fixed way to choose the target, whatever the player set */
  target?: TargetMode;
  /** mortar: seconds of flight */
  delay?: number;
  zone?: ZoneSpec;
  /** the attack exists but is not unlocked yet */
  off?: boolean;
  /** fires from the tower even without a target (ace, tack zone) */
  free?: boolean;
  /** a ray: how wide */
  width?: number;
}

/** what a support tower or hero gives to the towers in its radius */
export interface Aura {
  /** attack interval × rate (0.85 = 15% faster) */
  rate?: number;
  rangeMul?: number;
  pierce?: number;
  damage?: number;
  camo?: boolean;
  /** every hit pops every kind of bloon */
  normal?: boolean;
  moab?: number;
  /** cheaper towers and upgrades bought in the radius */
  discount?: number;
  /** cash from pops in the radius × */
  cash?: number;
  /** projectiles can pop lead (sharp → normal for lead) */
  lead?: boolean;
  /** the buff works only for these */
  only?: string[];
  cats?: Category[];
}

export type Category = 'primary' | 'military' | 'magic' | 'support' | 'hero';

export interface Income {
  /** bananas per round and the cash in each */
  bananas: number;
  value: number;
  /** cash added at the end of every round, no bananas */
  perRound?: number;
  /** keeps the cash in a bank that grows by `interest` each round, up to `cap` */
  bank?: { cap: number; interest: number };
  /** bananas are collected on their own */
  auto?: boolean;
  /** bananas stay longer on the ground */
  lifeMul?: number;
}

export type AbilityFx =
  /** attack interval × mul for dur seconds: self, every tower in range or every tower */
  | { k: 'rate'; mul: number; dur: number; scope: 'self' | 'range' | 'all'; pierce?: number; damage?: number }
  /** every bloon on the screen (or in range) is hit */
  | { k: 'nuke'; damage: number; type: DamageType; scope: 'screen' | 'range'; moabMul?: number; fx?: Effects }
  /** the strongest blimps are hit hard */
  | { k: 'snipe'; damage: number; count: number; fx?: Effects }
  | { k: 'cash'; amount: number }
  | { k: 'lives'; amount: number }
  /** a blimp up to `max` is pulled off the track and popped */
  | { k: 'hook'; count: number; max: BloonKind }
  /** missiles at random bloons */
  | { k: 'missiles'; count: number; spec: BlastSpec }
  /** a temporary flying helper */
  | { k: 'summon'; what: 'phoenix' | 'sentry' | 'plane' | 'storm'; dur: number }
  /** a loan: cash now, half of all income goes to pay it back */
  | { k: 'loan'; amount: number }
  /** patches on the track (brambles, a wall of trees) */
  | { k: 'zones'; count: number; spec: ZoneSpec };

export interface AbilitySpec {
  id: string;
  name: string;
  icon: string;
  desc: string;
  cooldown: number;
  fx: AbilityFx[];
}

export interface TowerStats {
  range: number;
  camo: boolean;
  attacks: AttackSpec[];
  /** support towers and heroes */
  aura?: Aura & { range: number };
  income?: Income;
  /** heli: chases bloons; ace: flies loops around where it was placed */
  fly?: 'heli' | 'ace';
  /** units per second in flight */
  flySpeed?: number;
  /** sees what any tower sees (sub with intel) */
  shareRange?: boolean;
  /** ability cooldowns × */
  cooldownMul?: number;
  /** sells for this share of what was spent */
  sellRate?: number;
  /** engineer: a sentry every `every` seconds that lives `life` seconds */
  sentry?: { every: number; life: number; tier: 0 | 1 | 2 | 3 };
  /** lives at the end of every round (a healing tower) */
  livesPerRound?: number;
  /** village: lets towers on the land shoot over water and the other way round — ignored */
  /** the tower itself looks bigger */
  scale?: number;
}

export interface Upgrade {
  name: string;
  desc: string;
  cost: number;
  apply: (s: TowerStats) => void;
  ability?: AbilitySpec;
}

export type TowerId =
  | 'dart'
  | 'boomerang'
  | 'bomb'
  | 'tack'
  | 'ice'
  | 'glue'
  | 'sniper'
  | 'sub'
  | 'boat'
  | 'ace'
  | 'heli'
  | 'mortar'
  | 'dartling'
  | 'wizard'
  | 'super'
  | 'ninja'
  | 'alch'
  | 'druid'
  | 'farm'
  | 'spike'
  | 'village'
  | 'engineer';

export interface TowerDef {
  id: TowerId;
  name: string;
  desc: string;
  cat: Category;
  cost: number;
  /** footprint radius */
  size: number;
  /** placed on water only */
  water?: boolean;
  /** player level that unlocks it */
  unlock: number;
  base: () => TowerStats;
  paths: [Upgrade[], Upgrade[], Upgrade[]];
  /** colours for drawing */
  color: string;
  accent: string;
  icon: string;
}

export interface HeroDef {
  id: string;
  name: string;
  title: string;
  desc: string;
  cost: number;
  /** monkey money to unlock; 0 = free */
  price: number;
  size: number;
  color: string;
  accent: string;
  icon: string;
  stats: (level: number) => TowerStats;
  /** what each level brings, index = level - 1 */
  levels: string[];
  abilities: { level: number; spec: AbilitySpec }[];
}

export type Difficulty = 'easy' | 'medium' | 'hard' | 'impoppable';

export interface ModeDef {
  id: string;
  name: string;
  desc: string;
  difficulty: Difficulty;
  startRound: number;
  endRound: number;
  cash: number;
  lives: number;
  costMul: number;
  /** only these kinds of towers */
  cats?: Category[];
  /** no cash from pops or the end of rounds (deflation) */
  noIncome?: boolean;
  /** CHIMPS: no selling, no powers, no continues, no farms' income, no end-of-round cash */
  chimps?: boolean;
  /** bloons keep coming, no pauses between rounds */
  apopalypse?: boolean;
  reverse?: boolean;
  moabHp?: number;
  cashMul?: number;
  /** everything goes faster */
  bloonSpeed?: number;
  /** all towers and upgrades, unlimited cash, bloons on demand */
  sandbox?: boolean;
  /** only these towers (daily challenges) */
  towers?: string[];
  /** the map of a daily challenge */
  map?: string;
  /** a boss comes in these rounds, each time stronger */
  boss?: number[];
  /** ceramic and blimps come fortified, lead too */
  fortified?: boolean;
  /** monkey money for winning */
  reward: number;
}

export interface MapDef {
  id: string;
  name: string;
  tier: 'beginner' | 'intermediate' | 'advanced' | 'expert';
  /** one or more tracks; bloons take them in turn */
  paths: [number, number][][];
  /** lakes and rivers: polygons */
  water: [number, number][][];
  /** trees and rocks: nothing can stand there */
  blockers: { x: number; y: number; r: number; kind: 'tree' | 'rock' | 'bush' | 'crystal' | 'cactus' | 'snowtree' | 'palm' | 'lava' }[];
  theme: 'meadow' | 'autumn' | 'snow' | 'desert' | 'lava' | 'beach' | 'night' | 'candy';
  /** path width */
  width?: number;
}
