import { BLOONS, REGROW_PARENT, RED_SPEED, immuneTo, isBoss, isMoab, layerHp, rbe } from './bloons';
import { A, B, P } from './build';
import { type Track, buildTrack, distToTrack, pointInPoly, reverseTrack, segDist2, trackAt, trackPointsNear } from './geom';
import { HEROES, heroLevel, heroXpFor, heroXpForRound } from './heroes';
import { perkCostMul, perkStats } from './knowledge';
import { PARAGONS, paragonDegree, paragonStats } from './paragons';
import { mapById } from './maps';
import { modeById, popCash, priceOf, roundBonus } from './modes';
import { type Group, freeplayHp, freeplaySpeed, roundGroups, roundLength } from './rounds';
import { TOWERS } from './towers';
import {
  type AbilitySpec,
  type AttackSpec,
  type BlastLook,
  type BlastSpec,
  type BloonKind,
  type Bonus,
  type DamageType,
  type Effects,
  type HeroDef,
  type MapDef,
  type ModeDef,
  type ProjSpec,
  type TargetMode,
  type TowerDef,
  type TowerStats,
  WORLD_H,
  WORLD_W,
  type ZoneSpec,
} from './types';

export interface Bloon {
  id: number;
  /** children keep the lineage of the bloon they came from: a projectile hits a lineage once */
  lin: number;
  kind: BloonKind;
  hp: number;
  camo: boolean;
  regrow: boolean;
  fort: boolean;
  /** what a regrow bloon grows back into */
  top: BloonKind;
  regrowT: number;
  path: number;
  d: number;
  x: number;
  y: number;
  a: number;
  r: number;
  moab: boolean;
  /** units per second */
  base: number;
  slowF: number;
  slowT: number;
  stunT: number;
  frozenT: number;
  glueF: number;
  glueT: number;
  glueDmg: number;
  glueTick: number;
  glueAcc: number;
  burnDmg: number;
  burnTick: number;
  burnT: number;
  burnAcc: number;
  burnBy: Tower | null;
  brittle: number;
  brittleT: number;
  hitT: number;
  dead: boolean;
}

export interface Mods {
  rate: number;
  range: number;
  pierce: number;
  damage: number;
  camo: boolean;
  normal: boolean;
  moab: number;
  cash: number;
  lead: boolean;
}

export type SummonKind = 'sentry' | 'phoenix' | 'plane' | 'storm';

export interface Tower {
  id: number;
  def: TowerDef | null;
  hero: HeroDef | null;
  summon: SummonKind | null;
  /** a summon credits its pops to the tower that made it */
  owner: Tower | null;
  x: number;
  y: number;
  /** where it shoots from: heli and ace move around */
  px: number;
  py: number;
  a: number;
  size: number;
  up: [number, number, number];
  stats: TowerStats;
  cd: number[];
  shots: number[];
  invested: number;
  pops: number;
  earned: number;
  priority: TargetMode;
  abilityCd: Record<string, number>;
  buffT: number;
  buffRate: number;
  buffPierce: number;
  buffDamage: number;
  mod: Mods;
  /** seconds left for a summon, Infinity for a real tower */
  life: number;
  level: number;
  xp: number;
  bank: number;
  orbit: number;
  sentryT: number;
  bananaLeft: number;
  bananaT: number;
  bananaGap: number;
  /** mortar: a point chosen by the player */
  tx: number | null;
  ty: number | null;
  spikes: number;
  zones: number;
  /** the round it was placed in: sold in the same round it returns everything */
  placedRound: number;
  /** a paragon: its degree, 1–100; 0 for an ordinary tower */
  paragon: number;
}

export interface Proj {
  spec: ProjSpec;
  owner: Tower;
  x: number;
  y: number;
  vx: number;
  vy: number;
  a: number;
  life: number;
  pierce: number;
  damage: number;
  hits: Set<number>;
  bounce: number;
  /** boomerang: turn rate */
  w: number;
  /** spikes: where it lands and how long the flight takes */
  lx: number;
  ly: number;
  landT: number;
  tgt: Bloon | null;
  normal: boolean;
  lead: boolean;
  moabAdd: number;
  fragged: boolean;
  dead: boolean;
}

export interface Zone {
  spec: ZoneSpec;
  owner: Tower | null;
  x: number;
  y: number;
  t: number;
  acc: number;
  /** traps from powers: how many bloons are left to catch */
  budget: number;
  power?: 'glue' | 'camo' | 'mine';
}

export interface Shell {
  x0: number;
  y0: number;
  x: number;
  y: number;
  t: number;
  total: number;
  blast: BlastSpec;
  owner: Tower;
  look: 'shell' | 'missile' | 'bomb';
}

export interface Banana {
  x: number;
  y: number;
  value: number;
  t: number;
  age: number;
  auto: boolean;
  crate: boolean;
  /** flying to the cash counter */
  fly: number;
}

export interface Fx {
  k: 'pop' | 'blast' | 'ring' | 'line' | 'chain' | 'text' | 'clink' | 'flash' | 'muzzle' | 'hook' | 'lose';
  x: number;
  y: number;
  t: number;
  max: number;
  r?: number;
  color?: string;
  x2?: number;
  y2?: number;
  pts?: number[];
  text?: string;
  look?: BlastLook;
  w?: number;
}

export type SimEvent =
  | { k: 'roundEnd'; round: number; bonus: number }
  | { k: 'win' }
  | { k: 'lose' }
  | { k: 'leak'; lives: number }
  | { k: 'heroLevel'; level: number }
  | { k: 'roundStart'; round: number };

export interface Hit {
  damage: number;
  type: DamageType;
  bonus?: Bonus;
  fx?: Effects;
  normal: boolean;
  lead: boolean;
  moabAdd: number;
  owner: Tower | null;
}

export interface Stats {
  pops: number;
  moabPops: number;
  leaked: number;
  cashEarned: number;
  abilities: number;
  powers: number;
  towersPlaced: number;
  tier5: number;
  badPops: number;
  paragons?: number;
  bosses?: number;
}

const CELL = 64;
const GRID_PAD = 128;
const COLS = Math.ceil((WORLD_W + GRID_PAD * 2) / CELL);
const ROWS = Math.ceil((WORLD_H + GRID_PAD * 2) / CELL);
const MAX_R = 48;
const MAX_FX = 420;
const NO_MODS: Mods = { rate: 1, range: 1, pierce: 0, damage: 0, camo: false, normal: false, moab: 0, cash: 1, lead: false };
const REGROW_TIME = 3;

export const towerDef = (id: string): TowerDef | undefined => TOWERS.find((t) => t.id === id);
export const heroDef = (id: string): HeroDef | undefined => HEROES.find((h) => h.id === id);

/** what the summoned helpers can do */
function summonStats(kind: SummonKind, tier = 0): TowerStats {
  if (kind === 'sentry') {
    const looks = [
      { look: 'nail' as const, damage: 1, pierce: 2, type: 'sharp' as DamageType },
      { look: 'bomb' as const, damage: 0, pierce: 1, type: 'explosion' as DamageType },
      { look: 'ice' as const, damage: 1, pierce: 3, type: 'cold' as DamageType },
      { look: 'plasma' as const, damage: 4, pierce: 6, type: 'plasma' as DamageType },
    ];
    const pick = tier === 1 ? looks[Math.floor(Math.random() * 3)]! : tier >= 2 ? looks[3]! : looks[0]!;
    const proj = P(pick.look, { damage: pick.damage, pierce: pick.pierce, type: pick.type, speed: 900, life: 0.4 });
    if (pick.look === 'bomb') proj.blast = B(28, 1, 12);
    if (pick.look === 'ice') proj.fx = { slow: { factor: 0.5, dur: 1.5 } };
    if (tier === 3) {
      proj.damage = 12;
      proj.pierce = 10;
      proj.bonus = { moab: 10 };
    }
    return { range: 120, camo: tier >= 2, attacks: [A('nail', 'aim', tier >= 3 ? 0.08 : 0.55, proj)] };
  }
  if (kind === 'phoenix') {
    return {
      range: 220,
      camo: true,
      fly: 'ace',
      flySpeed: 340,
      attacks: [A('fire', 'radial', 0.25, P('fireball', { damage: 4, pierce: 12, type: 'fire', speed: 600, life: 0.6, fx: { burn: { dmg: 2, tick: 0.5, dur: 3 } } }), { count: 8, free: true })],
    };
  }
  if (kind === 'plane') {
    return { range: 200, camo: true, fly: 'ace', flySpeed: 380, attacks: [A('darts', 'radial', 0.3, P('dart', { damage: 3, pierce: 6, speed: 900, life: 0.5 }), { count: 12, free: true })] };
  }
  return {
    range: 400,
    camo: true,
    fly: 'ace',
    flySpeed: 260,
    attacks: [A('wind', 'pulse', 0.5, P('tornado', { damage: 2, pierce: 60, type: 'normal', fx: { knock: { dist: 60, moab: true, chance: 0.6 } } }), { range: 150 })],
  };
}

export class Sim {
  readonly map: MapDef;
  readonly mode: ModeDef;
  readonly tracks: Track[];
  readonly width: number;
  bloons: Bloon[] = [];
  towers: Tower[] = [];
  projs: Proj[] = [];
  zones: Zone[] = [];
  shells: Shell[] = [];
  bananas: Banana[] = [];
  fx: Fx[] = [];
  sounds: string[] = [];
  events: SimEvent[] = [];
  cash: number;
  lives: number;
  /** the round being played, or the one to start next */
  round: number;
  /** bloons are coming or still on the field */
  active = false;
  /** a numbered round is being played */
  roundRunning = false;
  over: 'win' | 'lose' | null = null;
  freeplay = false;
  time = 0;
  debt = 0;
  boostT = 0;
  autoCollect = true;
  /** sandbox: send bloons by hand, no rounds at all */
  sandboxQueue: Group[] = [];
  heroId: string | null;
  stats: Stats = { pops: 0, moabPops: 0, leaked: 0, cashEarned: 0, abilities: 0, powers: 0, towersPlaced: 0, tier5: 0, badPops: 0 };
  livesAtStart: number;
  private nextId = 1;
  private spawnPath = 0;
  private spawners: { groups: Group[]; idx: number[]; t: number; round: number }[] = [];
  private moabMul = 1;
  private speedMul = 1;
  private cells: Bloon[][] = Array.from({ length: COLS * ROWS }, () => []);
  private fxCount = 0;
  /** the invisible owner of traps from powers */
  private powerOwner: Tower | null = null;
  /** the boss on the field, its full health and how many of its waves are left */
  boss: { b: Bloon; max: number; tier: number; spawnT: number; skulls: number } | null = null;

  /** monkey knowledge in this game */
  readonly perks: Set<string>;

  constructor(mapId: string, modeId: string, heroId: string | null, perks: string[] = []) {
    this.map = mapById(mapId);
    this.mode = modeById(modeId);
    this.heroId = heroId;
    this.perks = new Set(this.mode.chimps || this.mode.sandbox ? [] : perks);
    const raw = this.map.paths.map((p) => buildTrack(p));
    this.tracks = this.mode.reverse ? raw.map(reverseTrack) : raw;
    this.width = this.map.width ?? 42;
    this.cash = this.mode.cash + (this.perks.has('cash1') ? 100 : 0) + (this.perks.has('cash2') ? 200 : 0);
    this.lives = this.mode.lives + (this.perks.has('lives') && this.mode.lives > 1 ? 10 : 0);
    this.livesAtStart = this.lives;
    this.round = this.mode.startRound;
    this.prepareRound();
  }

  // ------------------------------------------------------------------ rounds

  private prepareRound() {
    this.moabMul = (this.mode.moabHp ?? 1) * freeplayHp(this.round);
    this.speedMul = (this.mode.bloonSpeed ?? 1) * freeplaySpeed(this.round);
  }

  get endRound() {
    return this.mode.endRound;
  }

  /** the next round starts (or, in apopalypse, the bloons start coming) */
  startRound() {
    if (this.roundRunning || this.over === 'lose') return;
    this.roundRunning = true;
    this.active = true;
    this.beginSpawner(this.round);
  }

  private beginSpawner(round: number) {
    const groups = roundGroups(round);
    this.spawners.push({ groups, idx: groups.map(() => 0), t: 0, round });
    const bossAt = this.mode.boss?.indexOf(round) ?? -1;
    if (bossAt >= 0) {
      const tier = bossAt + 1;
      const max = Math.round(20000 * tier * tier * this.moabMul);
      const b = this.addBloon('boss', max, false, false, false, 'boss', 0, 0, this.nextId++);
      this.boss = { b, max, tier, spawnT: 4, skulls: 3 };
      this.sounds.push('leakBig');
    }
    this.events.push({ k: 'roundStart', round });
    this.sounds.push('round');
    // farms drop their bananas through the round
    const len = Math.min(14, Math.max(4, roundLength(round) * 0.8));
    for (const t of this.towers) {
      const inc = t.stats.income;
      if (!inc || inc.bank || inc.bananas <= 0) continue;
      t.bananaLeft = inc.bananas;
      t.bananaGap = len / inc.bananas;
      t.bananaT = Math.random() * t.bananaGap;
    }
  }

  /** sandbox: send a stream of bloons right now */
  sendBloons(kind: BloonKind, count: number, flags: { camo?: boolean; regrow?: boolean; fort?: boolean }) {
    this.spawners.push({ groups: [{ kind, count, spacing: count > 20 ? 0.12 : 0.35, start: 0, ...flags }], idx: [0], t: 0, round: this.round });
    this.active = true;
  }

  private spawn(dt: number) {
    for (const s of this.spawners) {
      s.t += dt;
      for (let gi = 0; gi < s.groups.length; gi++) {
        const g = s.groups[gi]!;
        while (s.idx[gi]! < g.count && s.t >= g.start + s.idx[gi]! * g.spacing) {
          this.spawnBloon(g, s.idx[gi]!);
          s.idx[gi]!++;
        }
      }
    }
    const before = this.spawners.length;
    this.spawners = this.spawners.filter((s) => s.groups.some((g, i) => s.idx[i]! < g.count));
    // apopalypse: the next round comes as soon as this one is out (the last one waits for the field to clear)
    if (this.mode.apopalypse && this.roundRunning && this.spawners.length === 0 && before > 0 && !this.over) {
      if (this.round < this.mode.endRound || this.freeplay) {
        this.finishRound();
        this.beginSpawner(this.round);
      }
    }
  }

  private spawnBloon(g: Group, i: number) {
    const fortKind = g.kind === 'lead' || g.kind === 'ceramic' || isMoab(g.kind);
    const fort = !!g.fort || (!!this.mode.fortified && fortKind);
    const path = this.spawnPath++ % this.tracks.length;
    const id = this.nextId++;
    this.addBloon(g.kind, layerHp(g.kind, fort, this.moabMul), !!g.camo, !!g.regrow, fort, g.kind, path, -i * 0.001, id);
  }

  private addBloon(kind: BloonKind, hp: number, camo: boolean, regrow: boolean, fort: boolean, top: BloonKind, path: number, d: number, lin: number): Bloon {
    const def = BLOONS[kind];
    const tr = this.tracks[path]!;
    const p = trackAt(tr, d);
    const b: Bloon = {
      id: this.nextId++,
      lin,
      kind,
      hp,
      camo,
      regrow,
      fort,
      top,
      regrowT: 0,
      path,
      d: Math.max(0, d),
      x: p.x,
      y: p.y,
      a: p.a,
      r: def.r,
      moab: !!def.moab,
      base: RED_SPEED * def.speed * this.speedMul,
      slowF: 1,
      slowT: 0,
      stunT: 0,
      frozenT: 0,
      glueF: 1,
      glueT: 0,
      glueDmg: 0,
      glueTick: 1,
      glueAcc: 0,
      burnDmg: 0,
      burnTick: 1,
      burnT: 0,
      burnAcc: 0,
      burnBy: null,
      brittle: 0,
      brittleT: 0,
      hitT: 0,
      dead: false,
    };
    this.bloons.push(b);
    return b;
  }

  private finishRound() {
    const done = this.round;
    const bonus = this.mode.noIncome || this.mode.chimps || this.mode.sandbox ? 0 : Math.round(roundBonus(done) * (this.mode.cashMul ?? 1) * (this.perks.has('income') ? 1.1 : 1));
    if (bonus) this.earn(bonus);
    for (const t of this.towers) {
      const inc = t.stats.income;
      if (inc && !this.mode.noIncome && !this.mode.chimps) {
        if (inc.bank) {
          const fresh = inc.bananas * inc.value;
          t.bank = Math.min(inc.bank.cap, t.bank * (1 + inc.bank.interest) + fresh);
        }
        if (inc.perRound) {
          const c = inc.perRound * (this.mode.cashMul ?? 1);
          this.earn(c);
          t.earned += c;
        }
      }
      if (t.stats.livesPerRound) this.lives += t.stats.livesPerRound;
      if (t.hero) {
        const before = t.level;
        t.xp += heroXpForRound(done) * (this.perks.has('heroXp') ? 1.25 : 1);
        t.level = heroLevel(t.xp);
        if (t.level !== before) {
          t.stats = t.hero.stats(t.level);
          this.syncCd(t);
          this.heroLevelFx(t);
        }
      }
      t.bananaLeft = 0;
    }
    this.events.push({ k: 'roundEnd', round: done, bonus });
    this.round++;
    this.prepareRound();
    if (done >= this.mode.endRound && !this.freeplay && !this.over) {
      this.over = 'win';
      this.events.push({ k: 'win' });
      this.sounds.push('win');
    }
    this.livesAtStart = this.lives;
  }

  private checkRoundEnd() {
    if (!this.active) return;
    if (this.spawners.length > 0 || this.bloons.length > 0) return;
    this.active = false;
    if (!this.roundRunning) return;
    this.roundRunning = false;
    this.finishRound();
    // spikes and the like vanish between rounds, as in the original
    for (const p of this.projs) if (p.spec.stay && p.spec.life < 60) p.dead = true;
  }

  // ------------------------------------------------------------------ main step

  step(dt: number) {
    if (this.over === 'lose') return;
    this.time += dt;
    if (this.boostT > 0) this.boostT -= dt;
    this.spawn(dt);
    this.moveBloons(dt);
    this.rebuildGrid();
    this.updateMods();
    this.updateTowers(dt);
    this.updateProjs(dt);
    this.updateZones(dt);
    this.updateShells(dt);
    this.updateBananas(dt);
    this.updateFx(dt);
    this.cleanup();
    this.checkRoundEnd();
  }

  /** the boss keeps letting bloons out, and a whole wave at each quarter of its health */
  private bossStep(dt: number) {
    const bs = this.boss;
    if (!bs) return;
    if (bs.b.dead) {
      this.boss = null;
      return;
    }
    const b = bs.b;
    const kids: BloonKind[] = bs.tier === 1 ? ['ceramic', 'ceramic', 'rainbow', 'ceramic'] : ['moab', 'ceramic', 'ceramic', 'moab', 'ceramic'];
    bs.spawnT -= dt;
    if (bs.spawnT <= 0) {
      bs.spawnT = bs.tier === 1 ? 4 : 3;
      kids.forEach((k, i) => this.addBloon(k, layerHp(k, false, this.moabMul), false, false, false, k, b.path, b.d - 30 - i * 14, this.nextId++));
    }
    // skulls: at 75%, 50% and 25% of its health a big wave pours out
    while (bs.skulls > 0 && b.hp <= (bs.max * bs.skulls) / 4) {
      bs.skulls--;
      const wave: BloonKind[] = bs.tier === 1 ? ['moab', 'moab', ...Array<BloonKind>(10).fill('ceramic')] : ['bfb', 'bfb', 'moab', 'moab', 'moab', 'moab', ...Array<BloonKind>(8).fill('ceramic')];
      wave.forEach((k, i) => this.addBloon(k, layerHp(k, false, this.moabMul), i % 3 === 0, false, false, k, b.path, b.d - 20 - i * 12, this.nextId++));
      this.addFx({ k: 'ring', x: b.x, y: b.y, r: 120, t: 0.8, max: 0.8, color: '#b07aff' });
      this.sounds.push('bigboom');
    }
  }

  private moveBloons(dt: number) {
    this.bossStep(dt);
    for (const b of this.bloons) {
      if (b.dead) continue;
      if (b.hitT > 0) b.hitT -= dt;
      if (b.slowT > 0 && (b.slowT -= dt) <= 0) b.slowF = 1;
      if (b.stunT > 0) b.stunT -= dt;
      if (b.frozenT > 0) b.frozenT -= dt;
      if (b.brittleT > 0 && (b.brittleT -= dt) <= 0) b.brittle = 0;
      if (b.glueT > 0) {
        b.glueT -= dt;
        if (b.glueDmg > 0) {
          b.glueAcc += dt;
          while (b.glueAcc >= b.glueTick && !b.dead) {
            b.glueAcc -= b.glueTick;
            this.damage(b, b.glueDmg, 'acid', false, null, 0, null);
          }
        }
        if (b.glueT <= 0) {
          b.glueF = 1;
          b.glueDmg = 0;
        }
      }
      if (b.burnT > 0 && !b.dead) {
        b.burnT -= dt;
        b.burnAcc += dt;
        while (b.burnAcc >= b.burnTick && !b.dead) {
          b.burnAcc -= b.burnTick;
          if (!immuneTo(b.kind, 'fire')) this.damage(b, b.burnDmg, 'fire', false, b.burnBy, 0, null);
        }
      }
      if (b.dead) continue;
      if (b.regrow && b.kind !== b.top) {
        b.regrowT += dt;
        if (b.regrowT >= REGROW_TIME) {
          b.regrowT = 0;
          let next = REGROW_PARENT[b.kind];
          if (!next || BLOONS[next].rank >= BLOONS[b.top].rank) next = b.top;
          b.kind = next;
          b.hp = layerHp(next, b.fort, this.moabMul);
          b.r = BLOONS[next].r;
          b.base = RED_SPEED * BLOONS[next].speed * this.speedMul;
        }
      }
      let sp = b.base;
      if (b.stunT > 0 || b.frozenT > 0) sp = 0;
      else {
        let f = 1;
        if (b.slowT > 0) f = Math.min(f, b.slowF);
        if (b.glueT > 0) f = Math.min(f, b.glueF);
        sp *= f;
      }
      b.d += sp * dt;
      const tr = this.tracks[b.path]!;
      if (b.d >= tr.length) {
        this.leak(b);
        continue;
      }
      const p = trackAt(tr, b.d);
      b.x = p.x;
      b.y = p.y;
      b.a = p.a;
    }
  }

  private leak(b: Bloon) {
    b.dead = true;
    let n = b.hp;
    for (const c of BLOONS[b.kind].children) n += rbe(c, b.fort && b.moab, this.moabMul);
    this.stats.leaked += n;
    if (this.mode.sandbox) return;
    this.lives = Math.max(0, this.lives - n);
    this.events.push({ k: 'leak', lives: n });
    this.sounds.push(b.moab ? 'leakBig' : 'leak');
    if (this.lives <= 0 && !this.over) {
      this.over = 'lose';
      this.events.push({ k: 'lose' });
      this.sounds.push('lose');
    } else if (this.lives <= 0 && this.over === 'win') {
      this.over = 'lose';
      this.events.push({ k: 'lose' });
    }
  }

  // ------------------------------------------------------------------ grid

  private rebuildGrid() {
    for (const c of this.cells) c.length = 0;
    for (const b of this.bloons) {
      if (b.dead) continue;
      const cx = Math.max(0, Math.min(COLS - 1, Math.floor((b.x + GRID_PAD) / CELL)));
      const cy = Math.max(0, Math.min(ROWS - 1, Math.floor((b.y + GRID_PAD) / CELL)));
      this.cells[cy * COLS + cx]!.push(b);
    }
  }

  /** every live bloon whose cell touches the rectangle */
  private query(x0: number, y0: number, x1: number, y1: number, fn: (b: Bloon) => void | boolean) {
    const c0 = Math.max(0, Math.floor((x0 + GRID_PAD) / CELL));
    const c1 = Math.min(COLS - 1, Math.floor((x1 + GRID_PAD) / CELL));
    const r0 = Math.max(0, Math.floor((y0 + GRID_PAD) / CELL));
    const r1 = Math.min(ROWS - 1, Math.floor((y1 + GRID_PAD) / CELL));
    for (let r = r0; r <= r1; r++)
      for (let c = c0; c <= c1; c++) {
        const cell = this.cells[r * COLS + c]!;
        for (let i = 0; i < cell.length; i++) {
          const b = cell[i]!;
          if (!b.dead && fn(b) === true) return;
        }
      }
  }

  /** bloons within `range` of a point (measured to their edge) */
  inRange(x: number, y: number, range: number, camo: boolean, fn: (b: Bloon, d2: number) => void) {
    const visit = (b: Bloon) => {
      if (b.camo && !camo) return;
      const d2 = (b.x - x) ** 2 + (b.y - y) ** 2;
      const rr = range + b.r;
      if (d2 <= rr * rr) fn(b, d2);
    };
    if (!Number.isFinite(range) || range > 600) {
      for (const b of this.bloons) if (!b.dead && b.x > -8 && b.x < WORLD_W + 8 && b.y > -8 && b.y < WORLD_H + 8) visit(b);
    } else this.query(x - range - MAX_R, y - range - MAX_R, x + range + MAX_R, y + range + MAX_R, visit);
  }

  // ------------------------------------------------------------------ towers

  private updateMods() {
    for (const t of this.towers) {
      const m = t.mod === NO_MODS ? (t.mod = { ...NO_MODS }) : t.mod;
      m.rate = 1;
      m.range = 1;
      m.pierce = 0;
      m.damage = 0;
      m.camo = false;
      m.normal = false;
      m.moab = 0;
      m.cash = 1;
      m.lead = false;
    }
    for (const s of this.towers) {
      const au = s.stats.aura;
      if (!au) continue;
      for (const t of this.towers) {
        if (t === s) continue;
        if ((t.x - s.x) ** 2 + (t.y - s.y) ** 2 > (au.range + t.size) ** 2) continue;
        if (au.only && !au.only.includes(t.def?.id ?? '')) continue;
        if (au.cats && !au.cats.includes(t.hero ? 'hero' : (t.def?.cat ?? 'support'))) continue;
        const m = t.mod;
        if (au.rate) m.rate *= au.rate;
        if (au.rangeMul) m.range *= au.rangeMul;
        if (au.pierce) m.pierce += au.pierce;
        if (au.damage) m.damage += au.damage;
        if (au.camo) m.camo = true;
        if (au.normal) m.normal = true;
        if (au.moab) m.moab += au.moab;
        if (au.cash) m.cash = Math.max(m.cash, au.cash);
        if (au.lead) m.lead = true;
      }
    }
  }

  private credit(t: Tower): Tower {
    return t.owner ?? t;
  }

  private updateTowers(dt: number) {
    for (const t of this.towers) {
      if (t.life !== Infinity) t.life -= dt;
      for (const k in t.abilityCd) if (t.abilityCd[k]! > 0) t.abilityCd[k]! -= dt;
      if (t.buffT > 0 && (t.buffT -= dt) <= 0) {
        t.buffRate = 1;
        t.buffPierce = 0;
        t.buffDamage = 0;
      }
      this.fly(t, dt);
      if (t.stats.sentry && this.active) {
        t.sentryT -= dt;
        if (t.sentryT <= 0) {
          t.sentryT = t.stats.sentry.every;
          this.spawnSentry(t, t.stats.sentry.tier, t.stats.sentry.life);
        }
      }
      if (t.bananaLeft > 0) {
        t.bananaT -= dt;
        if (t.bananaT <= 0) {
          t.bananaT = t.bananaGap;
          t.bananaLeft--;
          this.dropBanana(t);
        }
      }
      const atks = t.stats.attacks;
      for (let i = 0; i < atks.length; i++) {
        const a = atks[i]!;
        if (a.off) continue;
        t.cd[i]! -= dt;
        if (t.cd[i]! > 0) continue;
        const interval = a.rate * t.mod.rate * (t.buffT > 0 ? t.buffRate : 1) * (this.boostT > 0 ? 0.5 : 1);
        if (this.fire(t, a, i)) {
          t.cd[i]! += interval;
          if (t.cd[i]! < 0) t.cd[i] = interval * 0.25;
        } else t.cd[i] = 0.05;
      }
    }
  }

  private fly(t: Tower, dt: number) {
    const f = t.stats.fly;
    if (!f) return;
    const speed = t.stats.flySpeed ?? 220;
    if (f === 'heli') {
      const b = this.pickTarget(t, Infinity, t.priority, false, t.x, t.y);
      const gx = b ? b.x : t.x;
      const gy = b ? b.y : t.y;
      const dx = gx - t.px;
      const dy = gy - t.py;
      const dist = Math.hypot(dx, dy);
      if (dist > (b ? 50 : 4)) {
        const step = Math.min(dist - (b ? 50 : 0), speed * dt);
        t.px += (dx / dist) * step;
        t.py += (dy / dist) * step;
        t.a = turn(t.a, Math.atan2(dy, dx), 5 * dt);
      }
      return;
    }
    const R = t.summon ? 200 : 150;
    t.orbit += (speed / R) * dt;
    const cx = t.summon ? WORLD_W / 2 : t.x;
    const cy = t.summon ? WORLD_H / 2 : t.y;
    const nx = cx + Math.cos(t.orbit) * R;
    const ny = cy + Math.sin(2 * t.orbit) * R * 0.55;
    t.a = Math.atan2(ny - t.py, nx - t.px);
    t.px = nx;
    t.py = ny;
  }

  /** the bloon a tower would shoot at */
  pickTarget(t: Tower, range: number, mode: TargetMode, moabOnly: boolean, x = t.px, y = t.py): Bloon | null {
    const camo = t.stats.camo || t.mod.camo;
    let best: Bloon | null = null;
    let score = -Infinity;
    this.inRange(x, y, range, camo, (b, d2) => {
      if (moabOnly && !b.moab) return;
      const left = this.tracks[b.path]!.length - b.d;
      const s = mode === 'first' ? -left : mode === 'last' ? left : mode === 'close' ? -d2 : BLOONS[b.kind].rank * 1e6 - left;
      if (s > score) {
        score = s;
        best = b;
      }
    });
    return best;
  }

  private rangeOf(t: Tower, a: AttackSpec): number {
    if (t.stats.shareRange) return Infinity;
    if (a.range !== undefined) return Number.isFinite(a.range) ? a.range * t.mod.range : Infinity;
    return t.stats.range * t.mod.range;
  }

  /** where a bloon will be in `time` seconds */
  private lead(b: Bloon, time: number): { x: number; y: number } {
    if (b.stunT > 0 || b.frozenT > 0) return { x: b.x, y: b.y };
    let f = 1;
    if (b.slowT > 0) f = Math.min(f, b.slowF);
    if (b.glueT > 0) f = Math.min(f, b.glueF);
    const p = trackAt(this.tracks[b.path]!, b.d + b.base * f * time);
    return { x: p.x, y: p.y };
  }

  private fire(t: Tower, a: AttackSpec, i: number): boolean {
    const range = this.rangeOf(t, a);
    const camo = t.stats.camo || t.mod.camo;
    const mode = a.target ?? t.priority;
    switch (a.mode) {
      case 'aim': {
        const b = this.pickTarget(t, range, mode, !!a.moabOnly);
        if (!b) return false;
        const dist = Math.hypot(b.x - t.px, b.y - t.py);
        const aim = a.proj.homing ? b : this.lead(b, dist / Math.max(1, a.proj.speed));
        const ang = Math.atan2(aim.y - t.py, aim.x - t.px);
        t.a = ang;
        const n = a.count ?? 1;
        const spread = ((a.spread ?? 0) * Math.PI) / 180;
        for (let k = 0; k < n; k++) this.shoot(t, a, i, t.px, t.py, ang + (k - (n - 1) / 2) * spread, b, dist);
        if (a.proj.look === 'bullet' || a.proj.look === 'laser') this.addFx({ k: 'muzzle', x: t.px + Math.cos(ang) * 16, y: t.py + Math.sin(ang) * 16, t: 0.06, max: 0.06 });
        this.sound(a.proj.look);
        return true;
      }
      case 'radial': {
        if (!a.free) {
          let any = false;
          this.inRange(t.px, t.py, range, camo, () => (any = true));
          if (!any) return false;
        }
        const n = a.count ?? 8;
        const off = t.stats.fly ? t.a : 0;
        for (let k = 0; k < n; k++) this.shoot(t, a, i, t.px, t.py, off + (k / n) * Math.PI * 2, null, range);
        t.shots[i]!++;
        this.sound(a.proj.look);
        return true;
      }
      case 'hit': {
        const b = this.pickTarget(t, range, mode, !!a.moabOnly);
        if (!b) return false;
        t.a = Math.atan2(b.y - t.py, b.x - t.px);
        const crit = this.critMul(t, a, i);
        const h = this.hitOf(t, a.proj, crit);
        const hit = new Set<number>([b.lin]);
        const pts: number[] = [t.px, t.py, b.x, b.y];
        if (a.proj.blast) this.explode(b.x, b.y, a.proj.blast, t);
        else this.hit(b, h);
        let last = b;
        for (let k = 0; k < (a.proj.bounce ?? 0); k++) {
          const nb = this.nearest(last.x, last.y, 140, camo, hit);
          if (!nb) break;
          hit.add(nb.lin);
          pts.push(nb.x, nb.y);
          if (a.proj.blast) this.explode(nb.x, nb.y, a.proj.blast, t);
          else this.hit(nb, h);
          last = nb;
        }
        this.addFx({ k: 'chain', x: t.px, y: t.py, pts, t: 0.12, max: 0.12, color: '#fff6b0', w: 2 });
        this.addFx({ k: 'muzzle', x: t.px + Math.cos(t.a) * 18, y: t.py + Math.sin(t.a) * 18, t: 0.07, max: 0.07 });
        this.sound('sniper');
        return true;
      }
      case 'pulse': {
        const list: Bloon[] = [];
        this.inRange(t.px, t.py, range, camo, (b) => (!a.moabOnly || b.moab) && list.push(b));
        if (!list.length) return false;
        const h = this.hitOf(t, a.proj, 1);
        const max = a.proj.pierce + t.mod.pierce + t.buffPierce;
        list.sort((p, q) => q.d - p.d);
        for (let k = 0; k < list.length && k < max; k++) this.hit(list[k]!, h);
        const look = a.proj.look;
        this.addFx({ k: 'ring', x: t.px, y: t.py, r: Number.isFinite(range) ? range : 300, t: 0.3, max: 0.3, color: look === 'ice' ? '#bfeaff' : look === 'fireball' ? '#ff8a2a' : look === 'tornado' ? '#d8f0ff' : '#ffffff' });
        this.sound(look === 'ice' ? 'freeze' : look === 'fireball' ? 'fire' : 'pulse');
        return true;
      }
      case 'spikes': {
        if (!this.active || t.spikes >= 40) return false;
        // «smart spikes» lie where the bloons are about to leave
        const spot = this.trackSpot(t.px, t.py, range, a.target === 'first' ? 'far' : 'random');
        if (!spot) return false;
        this.shoot(t, a, i, t.px, t.py, 0, null, 0, spot);
        return true;
      }
      case 'mortar': {
        let x: number;
        let y: number;
        if (t.tx !== null && t.ty !== null) {
          let any = false;
          this.inRange(t.tx, t.ty, 120, camo, () => (any = true));
          if (!any) return false;
          x = t.tx;
          y = t.ty;
        } else {
          const b = this.pickTarget(t, range, mode, !!a.moabOnly);
          if (!b) return false;
          const p = this.lead(b, a.delay ?? 0.6);
          x = p.x;
          y = p.y;
        }
        const n = a.count ?? 1;
        for (let k = 0; k < n; k++) {
          const sp = (a.spread ?? 18) * Math.sqrt(Math.random());
          const ang = Math.random() * Math.PI * 2;
          const blast = this.buffBlast(t, a.proj.blast ?? B(30, 1, 20));
          this.shells.push({ x0: t.px, y0: t.py, x: x + Math.cos(ang) * sp, y: y + Math.sin(ang) * sp, t: 0, total: a.delay ?? 0.6, blast, owner: t, look: a.proj.look === 'missile' ? 'missile' : 'shell' });
        }
        t.a = Math.atan2(y - t.py, x - t.px);
        this.sound('mortar');
        return true;
      }
      case 'chain': {
        const b = this.pickTarget(t, range, mode, !!a.moabOnly);
        if (!b) return false;
        const h = this.hitOf(t, a.proj, this.critMul(t, a, i));
        const hit = new Set<number>([b.lin]);
        const pts = [t.px, t.py, b.x, b.y];
        this.hit(b, h);
        let last = b;
        const jumps = a.proj.pierce + t.mod.pierce + t.buffPierce - 1;
        for (let k = 0; k < jumps; k++) {
          const nb = this.nearest(last.x, last.y, 90, true, hit);
          if (!nb) break;
          hit.add(nb.lin);
          pts.push(nb.x, nb.y);
          this.hit(nb, h);
          last = nb;
        }
        t.a = Math.atan2(b.y - t.py, b.x - t.px);
        this.addFx({ k: 'chain', x: t.px, y: t.py, pts, t: 0.18, max: 0.18, color: a.proj.color ?? '#bfe3ff', w: 3 });
        this.sound('zap');
        return true;
      }
      case 'beam': {
        const b = this.pickTarget(t, range, mode, !!a.moabOnly);
        if (!b) return false;
        const ang = Math.atan2(b.y - t.py, b.x - t.px);
        t.a = ang;
        const len = Number.isFinite(range) ? range + 60 : 1300;
        const x2 = t.px + Math.cos(ang) * len;
        const y2 = t.py + Math.sin(ang) * len;
        const w = a.width ?? 10;
        const list: { b: Bloon; d: number }[] = [];
        this.inRange(t.px, t.py, len, camo, (c, d2) => {
          if (segDist2(c.x, c.y, t.px, t.py, x2, y2) <= (w + c.r) ** 2) list.push({ b: c, d: d2 });
        });
        list.sort((p, q) => p.d - q.d);
        const h = this.hitOf(t, a.proj, 1);
        const max = a.proj.pierce + t.mod.pierce + t.buffPierce;
        for (let k = 0; k < list.length && k < max; k++) this.hit(list[k]!.b, h);
        this.addFx({ k: 'line', x: t.px, y: t.py, x2, y2, t: 0.08, max: 0.08, color: a.proj.color ?? '#ff3b3b', w: w * 1.4 });
        this.sound('laser');
        return true;
      }
      case 'zone': {
        if (!a.zone || t.zones >= 6) return false;
        const b = this.pickTarget(t, range, mode, false);
        if (!b) return false;
        const p = trackAt(this.tracks[b.path]!, Math.min(this.tracks[b.path]!.length, b.d + 50));
        if ((p.x - t.px) ** 2 + (p.y - t.py) ** 2 > (Number.isFinite(range) ? range * range : Infinity)) {
          this.zones.push({ spec: a.zone, owner: t, x: b.x, y: b.y, t: a.zone.dur, acc: 0, budget: Infinity });
        } else this.zones.push({ spec: a.zone, owner: t, x: p.x, y: p.y, t: a.zone.dur, acc: 0, budget: Infinity });
        t.zones++;
        this.sound('fire');
        return true;
      }
    }
  }

  private critMul(t: Tower, a: AttackSpec, i: number): number {
    const c = a.proj.crit;
    if (!c) return 1;
    t.shots[i]!++;
    if (c.every && t.shots[i]! % c.every === 0) return c.mult;
    if (c.chance && Math.random() < c.chance) return c.mult;
    return 1;
  }

  private hitOf(t: Tower, spec: ProjSpec, mul: number): Hit {
    return {
      damage: (spec.damage + t.mod.damage + t.buffDamage) * mul,
      type: spec.type,
      bonus: spec.bonus,
      fx: spec.fx,
      normal: t.mod.normal,
      lead: t.mod.lead,
      moabAdd: t.mod.moab,
      owner: t,
    };
  }

  private buffBlast(t: Tower, b: BlastSpec): BlastSpec {
    if (!t.mod.pierce && !t.mod.damage && !t.buffDamage && !t.buffPierce) return b;
    return { ...b, pierce: b.pierce + t.mod.pierce + t.buffPierce, damage: b.damage + t.mod.damage + t.buffDamage };
  }

  private nearest(x: number, y: number, r: number, camo: boolean, skip: Set<number>): Bloon | null {
    let best: Bloon | null = null;
    let bd = Infinity;
    this.inRange(x, y, r, camo, (b, d2) => {
      if (skip.has(b.lin) || d2 >= bd) return;
      bd = d2;
      best = b;
    });
    return best;
  }

  /** a point on a track within range: random, or the farthest along */
  private trackSpot(x: number, y: number, range: number, how: 'random' | 'far'): { x: number; y: number } | null {
    const r = Number.isFinite(range) ? range : 2000;
    const spots: { tr: number; d: number }[] = [];
    this.tracks.forEach((tr, ti) => {
      for (const d of trackPointsNear(tr, x, y, r)) spots.push({ tr: ti, d });
    });
    if (!spots.length) return null;
    const s = how === 'far' ? spots.reduce((p, q) => (q.d > p.d ? q : p)) : spots[Math.floor(Math.random() * spots.length)]!;
    const p = trackAt(this.tracks[s.tr]!, s.d);
    const j = this.width * 0.3;
    return { x: p.x + (Math.random() - 0.5) * j, y: p.y + (Math.random() - 0.5) * j };
  }

  private shoot(t: Tower, a: AttackSpec, i: number, x: number, y: number, ang: number, target: Bloon | null, dist: number, land?: { x: number; y: number }) {
    const spec = a.proj;
    const mul = a.mode === 'aim' || a.mode === 'radial' ? this.critMul(t, a, i) : 1;
    const p: Proj = {
      spec,
      owner: t,
      x,
      y,
      vx: Math.cos(ang) * spec.speed,
      vy: Math.sin(ang) * spec.speed,
      a: ang,
      life: spec.life,
      pierce: spec.pierce + t.mod.pierce + t.buffPierce,
      damage: (spec.damage + t.mod.damage + t.buffDamage) * mul,
      hits: new Set(),
      bounce: spec.bounce ?? 0,
      w: 0,
      lx: 0,
      ly: 0,
      landT: 0,
      tgt: spec.homing ? target : null,
      normal: t.mod.normal,
      lead: t.mod.lead,
      moabAdd: t.mod.moab,
      fragged: false,
      dead: false,
    };
    if (spec.boomer) {
      // a loop through the target and back: the circle's diameter is the way out
      const R = Math.max(40, Math.min(dist, 260) / 2);
      const dir = t.shots[i]! % 2 === 0 ? 1 : -1;
      t.shots[i]!++;
      p.w = (dir * spec.speed) / R;
      const h = ang - (dir * Math.PI) / 2;
      p.vx = Math.cos(h) * spec.speed;
      p.vy = Math.sin(h) * spec.speed;
      p.life = (Math.PI * 2 * R) / spec.speed;
    }
    if (land) {
      p.lx = land.x;
      p.ly = land.y;
      p.landT = 0.25;
      p.vx = (land.x - x) / 0.25;
      p.vy = (land.y - y) / 0.25;
      t.spikes++;
    }
    this.projs.push(p);
  }

  private spawnSentry(t: Tower, tier: 0 | 1 | 2 | 3, life: number) {
    for (let k = 0; k < 12; k++) {
      const ang = Math.random() * Math.PI * 2;
      const r = 30 + Math.random() * Math.min(110, t.stats.range * t.mod.range);
      const x = t.x + Math.cos(ang) * r;
      const y = t.y + Math.sin(ang) * r;
      if (!this.freeSpot(x, y, 10, false)) continue;
      this.addSummon('sentry', x, y, life, t, tier);
      return;
    }
  }

  private addSummon(kind: SummonKind, x: number, y: number, life: number, owner: Tower, tier: 0 | 1 | 2 | 3 = 0) {
    const stats = summonStats(kind, tier);
    const t = this.makeTower(null, null, x, y, stats);
    t.summon = kind;
    t.owner = owner;
    t.life = life;
    t.size = kind === 'sentry' ? 10 : 20;
    t.priority = owner.priority;
    this.towers.push(t);
  }

  // ------------------------------------------------------------------ projectiles

  private updateProjs(dt: number) {
    for (const p of this.projs) {
      if (p.dead) continue;
      const s = p.spec;
      if (p.landT > 0) {
        p.landT -= dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (p.landT <= 0) {
          p.x = p.lx;
          p.y = p.ly;
          p.vx = 0;
          p.vy = 0;
        }
        continue;
      }
      p.life -= dt;
      if (p.life <= 0 || p.owner.life <= 0) {
        p.dead = true;
        continue;
      }
      if (s.homing) {
        if (!p.tgt || p.tgt.dead || p.hits.has(p.tgt.lin)) p.tgt = this.nearest(p.x, p.y, 220, p.owner.stats.camo || p.owner.mod.camo, p.hits);
        if (p.tgt) {
          const want = Math.atan2(p.tgt.y - p.y, p.tgt.x - p.x);
          const cur = Math.atan2(p.vy, p.vx);
          const na = turn(cur, want, s.homing * dt);
          p.vx = Math.cos(na) * s.speed;
          p.vy = Math.sin(na) * s.speed;
        }
      }
      if (p.w) {
        const na = Math.atan2(p.vy, p.vx) + p.w * dt;
        p.vx = Math.cos(na) * s.speed;
        p.vy = Math.sin(na) * s.speed;
      }
      const x0 = p.x;
      const y0 = p.y;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (s.stay) {
        // lying spikes slow down to nothing
        p.vx *= 0.9;
        p.vy *= 0.9;
      }
      p.a = s.boomer || s.look === 'shuriken' || s.look === 'glaive' || s.look === 'blade' ? p.a + dt * 18 : Math.atan2(p.vy, p.vx) || p.a;
      if (p.x < -80 || p.x > WORLD_W + 80 || p.y < -80 || p.y > WORLD_H + 80) {
        p.dead = true;
        continue;
      }
      this.collide(p, x0, y0);
    }
  }

  private collide(p: Proj, x0: number, y0: number) {
    const s = p.spec;
    const reach = s.size + MAX_R;
    const hits: Bloon[] = [];
    this.query(Math.min(x0, p.x) - reach, Math.min(y0, p.y) - reach, Math.max(x0, p.x) + reach, Math.max(y0, p.y) + reach, (b) => {
      if (p.hits.has(b.lin)) return;
      const rr = b.r + s.size;
      if (segDist2(b.x, b.y, x0, y0, p.x, p.y) <= rr * rr) hits.push(b);
    });
    if (!hits.length) return;
    // the nearest first along the flight
    if (hits.length > 1) hits.sort((a, b) => (a.x - x0) ** 2 + (a.y - y0) ** 2 - ((b.x - x0) ** 2 + (b.y - y0) ** 2));
    for (const b of hits) {
      if (p.dead) return;
      if (b.dead || p.hits.has(b.lin)) continue;
      this.projHit(p, b);
    }
  }

  private projHit(p: Proj, b: Bloon) {
    const s = p.spec;
    p.hits.add(b.lin);
    const t = p.owner;
    if (s.blast) {
      this.explode(p.x, p.y, this.buffBlast(t, s.blast), t, p);
    } else {
      this.hit(b, { damage: p.damage, type: s.type, bonus: s.bonus, fx: s.fx, normal: p.normal, lead: p.lead, moabAdd: p.moabAdd, owner: t });
    }
    if (s.frags && !p.fragged) {
      p.fragged = true;
      const n = s.frags.count;
      for (let k = 0; k < n; k++) {
        const ang = (k / n) * Math.PI * 2 + Math.random() * 0.3;
        const f = s.frags.spec;
        this.projs.push({
          spec: f,
          owner: t,
          x: p.x,
          y: p.y,
          vx: Math.cos(ang) * f.speed,
          vy: Math.sin(ang) * f.speed,
          a: ang,
          life: f.life,
          pierce: f.pierce,
          damage: f.damage + t.mod.damage,
          hits: new Set([b.lin]),
          bounce: 0,
          w: 0,
          lx: 0,
          ly: 0,
          landT: 0,
          tgt: null,
          normal: p.normal,
          lead: p.lead,
          moabAdd: p.moabAdd,
          fragged: !f.frags,
          dead: false,
        });
      }
    }
    p.pierce -= s.blast ? Infinity : 1;
    if (p.pierce <= 0) {
      p.dead = true;
      if (s.stay) t.spikes = Math.max(0, t.spikes - 1);
      return;
    }
    if (p.bounce > 0) {
      const nb = this.nearest(p.x, p.y, 160, t.stats.camo || t.mod.camo, p.hits);
      if (nb) {
        p.bounce--;
        const ang = Math.atan2(nb.y - p.y, nb.x - p.x);
        p.vx = Math.cos(ang) * s.speed;
        p.vy = Math.sin(ang) * s.speed;
        p.life = Math.max(p.life, 0.35);
      }
    }
  }

  explode(x: number, y: number, bl: BlastSpec, owner: Tower | null, from?: Proj) {
    const list: { b: Bloon; d: number }[] = [];
    this.query(x - bl.radius - MAX_R, y - bl.radius - MAX_R, x + bl.radius + MAX_R, y + bl.radius + MAX_R, (b) => {
      const d2 = (b.x - x) ** 2 + (b.y - y) ** 2;
      if (d2 <= (bl.radius + b.r) ** 2) list.push({ b, d: d2 });
    });
    list.sort((a, b) => a.d - b.d);
    const h: Hit = {
      damage: bl.damage,
      type: bl.type,
      bonus: bl.bonus,
      fx: bl.fx,
      normal: from?.normal ?? owner?.mod.normal ?? false,
      lead: from?.lead ?? false,
      moabAdd: from?.moabAdd ?? owner?.mod.moab ?? 0,
      owner,
    };
    for (let k = 0; k < list.length && k < bl.pierce; k++) this.hit(list[k]!.b, h);
    this.addFx({ k: 'blast', x, y, r: bl.radius, t: 0.35, max: 0.35, look: bl.look ?? 'boom' });
    this.sound(bl.look === 'ice' ? 'freeze' : bl.radius > 60 ? 'bigboom' : 'boom');
  }

  // ------------------------------------------------------------------ damage

  hit(b: Bloon, h: Hit) {
    if (b.dead) return;
    const normal = h.normal || h.type === 'normal' || (h.lead && b.kind === 'lead');
    if (!normal && immuneTo(b.kind, h.type)) {
      if (Math.random() < 0.3) this.addFx({ k: 'clink', x: b.x, y: b.y, t: 0.25, max: 0.25 });
      this.sound('clink');
      return;
    }
    let dmg = h.damage;
    const bo = h.bonus;
    if (bo) {
      if (b.moab && bo.moab) dmg += bo.moab;
      if (b.kind === 'ceramic' && bo.ceramic) dmg += bo.ceramic;
      if (b.fort && bo.fort) dmg += bo.fort;
      if (b.camo && bo.camo) dmg += bo.camo;
      if (b.kind === 'lead' && bo.lead) dmg += bo.lead;
      if (isBoss(b.kind) && bo.boss) dmg += bo.boss;
      if ((b.stunT > 0 || b.frozenT > 0) && bo.stunned) dmg += bo.stunned;
    }
    if (b.moab) dmg += h.moabAdd;
    if (b.brittleT > 0 && dmg > 0) dmg += b.brittle;
    const out: Bloon[] | null = h.fx ? [] : null;
    this.damage(b, dmg, h.type, normal, h.owner, h.fx?.cash ?? 0, out);
    if (h.fx) {
      if (!b.dead) this.applyFx(b, h.fx, h.owner);
      else for (const c of out!) this.applyFx(c, h.fx, h.owner);
    }
  }

  private applyFx(b: Bloon, fx: Effects, owner: Tower | null) {
    const boss = isBoss(b.kind);
    if (fx.slow && (!b.moab || fx.slow.moab) && !boss) {
      if (b.slowT <= 0 || fx.slow.factor <= b.slowF) b.slowF = fx.slow.factor;
      b.slowT = Math.max(b.slowT, fx.slow.dur);
    }
    if (fx.stun && (!b.moab || fx.stun.moab) && !boss) b.stunT = Math.max(b.stunT, b.moab ? fx.stun.dur * 0.5 : fx.stun.dur);
    if (fx.freeze && (!b.moab || fx.freeze.moab) && !boss && b.kind !== 'white' && b.kind !== 'zebra' && b.kind !== 'lead') {
      b.frozenT = Math.max(b.frozenT, b.moab ? fx.freeze.dur * 0.4 : fx.freeze.dur);
    }
    if (fx.burn && !immuneTo(b.kind, 'fire')) {
      b.burnDmg = Math.max(b.burnDmg, fx.burn.dmg);
      b.burnTick = fx.burn.tick;
      b.burnT = Math.max(b.burnT, fx.burn.dur);
      b.burnBy = owner;
    }
    if (fx.glue && (!b.moab || fx.glue.moab)) {
      if (b.glueT <= 0 || fx.glue.factor <= b.glueF) b.glueF = boss ? Math.max(0.8, fx.glue.factor) : fx.glue.factor;
      b.glueT = Math.max(b.glueT, fx.glue.dur);
      if (fx.glue.dmg) {
        b.glueDmg = Math.max(b.glueDmg, fx.glue.dmg);
        b.glueTick = fx.glue.tick ?? 1;
      }
    }
    if (fx.knock && (!b.moab || fx.knock.moab) && !boss && (fx.knock.chance === undefined || Math.random() < fx.knock.chance)) {
      b.d = Math.max(0, b.d - (b.moab ? fx.knock.dist * 0.5 : fx.knock.dist));
    }
    if (fx.stripCamo) b.camo = false;
    if (fx.stripRegrow) b.regrow = false;
    if (fx.stripFort && b.fort) {
      b.fort = false;
      b.hp = Math.min(b.hp, layerHp(b.kind, false, this.moabMul));
    }
    if (fx.brittle && (!b.moab || fx.brittle.moab)) {
      b.brittle = Math.max(b.brittle, fx.brittle.add);
      b.brittleT = Math.max(b.brittleT, fx.brittle.dur);
    }
  }

  /** take `amount` off the bloon: what is left over pops through its children */
  private damage(b: Bloon, amount: number, type: DamageType, normal: boolean, owner: Tower | null, cashExtra: number, out: Bloon[] | null) {
    b.hitT = 0.1;
    if (amount <= 0 || b.dead) return;
    if (amount < b.hp) {
      b.hp -= amount;
      return;
    }
    const rest = amount - b.hp;
    b.dead = true;
    this.popLayer(b.kind, b.x, b.y, owner, cashExtra);
    this.children(b.kind, rest, type, normal, owner, cashExtra, out, b.d, b.path, b.lin, b.camo, b.regrow, b.fort, b.top);
  }

  private children(
    kind: BloonKind,
    rest: number,
    type: DamageType,
    normal: boolean,
    owner: Tower | null,
    cashExtra: number,
    out: Bloon[] | null,
    d: number,
    path: number,
    lin: number,
    camo: boolean,
    regrow: boolean,
    fort: boolean,
    top: BloonKind,
  ) {
    const kids = BLOONS[kind].children;
    const n = kids.length;
    const parentMoab = isMoab(kind);
    const gap = parentMoab ? 16 : 7;
    for (let i = 0; i < n; i++) {
      const ck = kids[i]!;
      const cfort = fort && parentMoab;
      const ccamo = camo || kind === 'ddt';
      const cregrow = regrow || kind === 'ddt';
      const ctop = regrow && !isMoab(top) ? top : ck;
      const hp = layerHp(ck, cfort, this.moabMul);
      const cd = d + (i - (n - 1) / 2) * gap;
      if (rest > 0 && (normal || !immuneTo(ck, type))) {
        if (rest >= hp) {
          const p = trackAt(this.tracks[path]!, cd);
          this.popLayer(ck, p.x, p.y, owner, cashExtra);
          this.children(ck, rest - hp, type, normal, owner, cashExtra, out, cd, path, lin, ccamo, cregrow, cfort, ctop);
          continue;
        }
        const c = this.addBloon(ck, hp - rest, ccamo, cregrow, cfort, ctop, path, cd, lin);
        out?.push(c);
      } else {
        const c = this.addBloon(ck, hp, ccamo, cregrow, cfort, ctop, path, cd, lin);
        out?.push(c);
      }
    }
  }

  private popLayer(kind: BloonKind, x: number, y: number, owner: Tower | null, cashExtra: number) {
    this.stats.pops++;
    const moab = isMoab(kind);
    if (moab) this.stats.moabPops++;
    if (kind === 'bad') this.stats.badPops++;
    if (kind === 'boss') {
      this.stats.bosses = (this.stats.bosses ?? 0) + 1;
      this.addFx({ k: 'flash', x, y, t: 0.8, max: 0.8, color: '#e0c0ff' });
      this.sounds.push('win');
    }
    const who = owner ? this.credit(owner) : null;
    if (who) who.pops++;
    if (!this.mode.noIncome && !this.mode.sandbox) {
      const c = popCash(this.round) * (this.mode.cashMul ?? 1) * (owner?.mod.cash ?? 1) + cashExtra;
      this.earn(c);
      if (who && cashExtra) who.earned += cashExtra;
    }
    if (this.fxCount < MAX_FX) this.addFx({ k: 'pop', x, y, t: moab ? 0.5 : 0.22, max: moab ? 0.5 : 0.22, color: BLOONS[kind].color, r: moab ? BLOONS[kind].r * 1.6 : 12 });
    this.sound(moab ? 'moabPop' : 'pop');
  }

  private earn(c: number) {
    if (this.debt > 0) {
      const pay = Math.min(this.debt, c * 0.5);
      this.debt -= pay;
      c -= pay;
    }
    this.cash += c;
    this.stats.cashEarned += c;
  }

  // ------------------------------------------------------------------ zones, shells, bananas, effects

  private updateZones(dt: number) {
    for (const z of this.zones) {
      z.t -= dt;
      if (z.t <= 0 || z.budget <= 0) {
        if (z.owner) z.owner.zones = Math.max(0, z.owner.zones - 1);
        continue;
      }
      z.acc += dt;
      if (z.acc < z.spec.tick) continue;
      z.acc -= z.spec.tick;
      const s = z.spec;
      if (z.power === 'mine') {
        let blimp: Bloon | null = null;
        this.query(z.x - s.radius - MAX_R, z.y - s.radius - MAX_R, z.x + s.radius + MAX_R, z.y + s.radius + MAX_R, (b) => {
          if (b.moab && (b.x - z.x) ** 2 + (b.y - z.y) ** 2 <= (s.radius + b.r) ** 2) {
            blimp = b;
            return true;
          }
        });
        if (blimp) {
          this.explode(z.x, z.y, B(80, s.damage, 30, { type: 'normal', look: 'fire', bonus: { moab: 1000 } }), null);
          z.budget = 0;
        }
        continue;
      }
      let n = 0;
      const owner = z.owner;
      const h: Hit = { damage: s.damage, type: s.type, bonus: s.bonus, fx: s.fx, normal: owner?.mod.normal ?? false, lead: false, moabAdd: 0, owner };
      this.query(z.x - s.radius - MAX_R, z.y - s.radius - MAX_R, z.x + s.radius + MAX_R, z.y + s.radius + MAX_R, (b) => {
        if (n >= s.pierce || z.budget <= 0) return true;
        if ((b.x - z.x) ** 2 + (b.y - z.y) ** 2 > (s.radius + b.r) ** 2) return;
        if (z.power === 'camo' && !b.camo) return;
        if (z.power === 'glue' && b.glueT > 0) return;
        this.hit(b, h);
        n++;
        if (z.power) z.budget--;
      });
    }
    this.zones = this.zones.filter((z) => z.t > 0 && z.budget > 0);
  }

  private updateShells(dt: number) {
    for (const s of this.shells) {
      s.t += dt;
      if (s.t >= s.total) this.explode(s.x, s.y, s.blast, s.owner);
    }
    this.shells = this.shells.filter((s) => s.t < s.total);
  }

  private dropBanana(t: Tower) {
    const inc = t.stats.income!;
    if (this.mode.noIncome || this.mode.chimps) return;
    const ang = Math.random() * Math.PI * 2;
    const r = 20 + Math.random() * 40;
    const value = inc.value * (this.mode.cashMul ?? 1) * (this.perks.has('farm') ? 1.1 : 1);
    this.bananas.push({
      x: Math.max(10, Math.min(WORLD_W - 10, t.x + Math.cos(ang) * r)),
      y: Math.max(10, Math.min(WORLD_H - 10, t.y + Math.sin(ang) * r)),
      value,
      t: 14 * (inc.lifeMul ?? 1),
      age: 0,
      auto: this.autoCollect || !!inc.auto,
      crate: inc.value >= 60,
      fly: -1,
    });
    t.earned += value;
  }

  /** a tap on the field picks up the bananas under the finger */
  collectAt(x: number, y: number): boolean {
    let got = false;
    for (const b of this.bananas) {
      if (b.fly >= 0) continue;
      if ((b.x - x) ** 2 + (b.y - y) ** 2 <= 40 * 40) {
        b.fly = 0;
        got = true;
      }
    }
    return got;
  }

  private updateBananas(dt: number) {
    for (const b of this.bananas) {
      if (b.fly >= 0) {
        b.fly += dt * 2.2;
        if (b.fly >= 1) {
          this.earn(b.value);
          this.addFx({ k: 'text', x: b.x, y: b.y - 10, t: 0.8, max: 0.8, text: `+$${Math.round(b.value)}`, color: '#ffe14d' });
          this.sound('cash');
          b.t = -1;
        }
        continue;
      }
      b.age += dt;
      b.t -= dt;
      if (b.auto && b.age > 0.9) b.fly = 0;
    }
    this.bananas = this.bananas.filter((b) => b.t > 0 || (b.fly >= 0 && b.fly < 1));
  }

  addFx(f: Fx) {
    if (this.fx.length >= MAX_FX) return;
    this.fx.push(f);
  }

  private updateFx(dt: number) {
    for (const f of this.fx) f.t -= dt;
    this.fx = this.fx.filter((f) => f.t > 0);
    this.fxCount = this.fx.length;
  }

  private sound(name: string) {
    if (this.sounds.length < 40) this.sounds.push(name);
  }

  private cleanup() {
    this.bloons = this.bloons.filter((b) => !b.dead);
    if (this.projs.some((p) => p.dead)) {
      for (const p of this.projs) if (p.dead && p.spec.stay && p.landT <= 0 && p.pierce > 0) p.owner.spikes = Math.max(0, p.owner.spikes - 1);
      this.projs = this.projs.filter((p) => !p.dead);
    }
    if (this.towers.some((t) => t.life <= 0)) this.towers = this.towers.filter((t) => t.life > 0);
  }

  // ------------------------------------------------------------------ building

  isWater(x: number, y: number): boolean {
    return this.map.water.some((w) => pointInPoly(x, y, w));
  }

  /** is there room for a tower of this size; water towers go on water, the rest on land */
  freeSpot(x: number, y: number, size: number, water: boolean): boolean {
    if (x < size * 0.6 || y < size * 0.6 || x > WORLD_W - size * 0.6 || y > WORLD_H - size * 0.6) return false;
    for (const tr of this.tracks) if (distToTrack(tr, x, y) < this.width / 2 + size - 3) return false;
    for (const bl of this.map.blockers) if ((bl.x - x) ** 2 + (bl.y - y) ** 2 < (bl.r + size * 0.75) ** 2) return false;
    const k = size * 0.6;
    const pts: [number, number][] = [
      [x, y],
      [x + k, y],
      [x - k, y],
      [x, y + k],
      [x, y - k],
    ];
    for (const [px, py] of pts) if (this.isWater(px, py) !== water) return false;
    for (const t of this.towers) {
      if (t.summon) continue;
      if ((t.x - x) ** 2 + (t.y - y) ** 2 < (t.size + size) ** 2 * 0.85) return false;
    }
    return true;
  }

  allowed(def: TowerDef): boolean {
    if (this.mode.towers && !this.mode.towers.includes(def.id)) return false;
    return !this.mode.cats || this.mode.cats.includes(def.cat);
  }

  /** cash discount from villages that cover a point */
  discountAt(x: number, y: number): number {
    let d = 0;
    for (const t of this.towers) {
      const au = t.stats.aura;
      if (au?.discount && (t.x - x) ** 2 + (t.y - y) ** 2 <= au.range * au.range) d = Math.max(d, au.discount);
    }
    return d;
  }

  towerCost(def: TowerDef, x?: number, y?: number): number {
    const disc = x !== undefined && y !== undefined ? this.discountAt(x, y) : 0;
    return priceOf(def.cost * (1 - disc) * perkCostMul(this.perks, def.cat), this.mode.costMul);
  }

  heroCost(h: HeroDef): number {
    return priceOf(h.cost, this.mode.costMul);
  }

  get hasHero(): boolean {
    return this.towers.some((t) => t.hero);
  }

  private makeTower(def: TowerDef | null, hero: HeroDef | null, x: number, y: number, stats: TowerStats): Tower {
    return {
      id: this.nextId++,
      def,
      hero,
      summon: null,
      owner: null,
      x,
      y,
      px: x,
      py: y,
      a: -Math.PI / 2,
      size: def?.size ?? hero?.size ?? 12,
      up: [0, 0, 0],
      stats,
      cd: stats.attacks.map(() => 0),
      shots: stats.attacks.map(() => 0),
      invested: 0,
      pops: 0,
      earned: 0,
      priority: 'first',
      abilityCd: {},
      buffT: 0,
      buffRate: 1,
      buffPierce: 0,
      buffDamage: 0,
      mod: NO_MODS,
      life: Infinity,
      level: 1,
      xp: 0,
      bank: 0,
      orbit: Math.random() * Math.PI * 2,
      sentryT: 2,
      bananaLeft: 0,
      bananaT: 0,
      bananaGap: 1,
      tx: null,
      ty: null,
      spikes: 0,
      zones: 0,
      placedRound: this.round,
      paragon: 0,
    };
  }

  place(id: string, x: number, y: number): Tower | null {
    if (id.startsWith('hero:')) {
      const h = heroDef(id.slice(5));
      if (!h || this.hasHero) return null;
      const cost = this.heroCost(h);
      if ((!this.mode.sandbox && this.cash < cost) || !this.freeSpot(x, y, h.size, false)) return null;
      const t = this.makeTower(null, h, x, y, h.stats(1));
      if (this.perks.has('heroStart')) {
        t.xp = heroXpFor(3);
        t.level = heroLevel(t.xp);
        this.recompute(t);
      }
      t.invested = cost;
      if (!this.mode.sandbox) this.cash -= cost;
      this.towers.push(t);
      this.sounds.push('place');
      return t;
    }
    const def = towerDef(id);
    if (!def || !this.allowed(def)) return null;
    const cost = this.towerCost(def, x, y);
    if ((!this.mode.sandbox && this.cash < cost) || !this.freeSpot(x, y, def.size, !!def.water)) return null;
    const t = this.makeTower(def, null, x, y, def.base());
    this.recompute(t);
    t.invested = cost;
    if (!this.mode.sandbox) this.cash -= cost;
    this.towers.push(t);
    this.stats.towersPlaced++;
    this.sounds.push('place');
    return t;
  }

  /** what the next upgrade of a path is and whether it can be bought */
  upgradeState(t: Tower, path: number): { state: 'ok' | 'cash' | 'max' | 'locked'; cost: number; tier: number } {
    const def = t.def;
    if (!def || t.paragon) return { state: t.paragon ? 'max' : 'locked', cost: 0, tier: t.paragon ? 5 : 0 };
    const tier = t.up[path]!;
    if (tier >= 5) return { state: 'max', cost: 0, tier };
    const others = t.up.filter((v, i) => i !== path);
    const used = others.filter((v) => v > 0).length;
    if (tier === 0 && used >= 2) return { state: 'locked', cost: 0, tier };
    if (tier + 1 >= 3 && others.some((v) => v >= 3)) return { state: 'locked', cost: 0, tier };
    const u = def.paths[path]![tier]!;
    const disc = tier < 3 ? this.discountAt(t.x, t.y) : 0;
    const cost = priceOf(u.cost * (1 - disc) * perkCostMul(this.perks, def.cat), this.mode.costMul);
    if (!this.mode.sandbox && this.cash < cost) return { state: 'cash', cost, tier };
    return { state: 'ok', cost, tier };
  }

  upgrade(t: Tower, path: number): boolean {
    const st = this.upgradeState(t, path);
    if (st.state !== 'ok' || !t.def) return false;
    if (!this.mode.sandbox) this.cash -= st.cost;
    t.invested += st.cost;
    t.up[path]!++;
    if (t.up[path] === 5) this.stats.tier5++;
    this.recompute(t);
    this.sounds.push('upgrade');
    return true;
  }

  recompute(t: Tower) {
    const pg = t.paragon && t.def ? paragonStats(t.def.id, t.paragon) : null;
    if (pg) {
      t.stats = pg;
    } else if (t.hero) {
      t.stats = t.hero.stats(t.level);
    } else if (t.def) {
      const s = t.def.base();
      for (let p = 0; p < 3; p++) for (let k = 0; k < t.up[p]!; k++) t.def.paths[p]![k]!.apply(s);
      perkStats(this.perks, t.def.id, s);
      t.stats = s;
    }
    this.syncCd(t);
  }

  private syncCd(t: Tower) {
    const n = t.stats.attacks.length;
    while (t.cd.length < n) t.cd.push(0);
    while (t.shots.length < n) t.shots.push(0);
    t.cd.length = n;
    t.shots.length = n;
  }

  /** can this tower become a paragon: every path at tier 5 somewhere among the towers of its kind */
  paragonState(t: Tower): { state: 'none' | 'need' | 'cash' | 'ok'; cost: number; degree: number; missing: number[] } {
    const def = t.def;
    const pd = def ? PARAGONS[def.id] : undefined;
    if (!def || !pd || t.paragon || !t.up.includes(5)) return { state: 'none', cost: 0, degree: 0, missing: [] };
    if (this.towers.some((o) => o.paragon && o.def === def)) return { state: 'none', cost: 0, degree: 0, missing: [] };
    const kin = this.towers.filter((o) => o.def === def && !o.summon);
    const missing = [0, 1, 2].filter((p) => !kin.some((o) => o.up[p] === 5));
    const cost = priceOf(pd.cost, this.mode.costMul);
    // the three fifth tiers are the price of entry; whatever more was spent on the kind raises the degree
    const fifths = [0, 1, 2].map((p) => def.paths[p]!.reduce((a, u) => a + u.cost, 0)).reduce((a, b) => a + b, 0) * this.mode.costMul;
    const spent = kin.reduce((a, o) => a + o.invested, 0);
    const degree = paragonDegree(Math.max(0, spent - fifths - def.cost * 3 * this.mode.costMul));
    if (missing.length) return { state: 'need', cost, degree, missing };
    if (!this.mode.sandbox && this.cash < cost) return { state: 'cash', cost, degree, missing };
    return { state: 'ok', cost, degree, missing };
  }

  buyParagon(t: Tower): boolean {
    const st = this.paragonState(t);
    if (st.state !== 'ok' || !t.def) return false;
    if (!this.mode.sandbox) this.cash -= st.cost;
    const kin = this.towers.filter((o) => o !== t && o.def === t.def && !o.summon);
    for (const o of kin) {
      t.pops += o.pops;
      t.invested += o.invested;
      this.addFx({ k: 'line', x: o.x, y: o.y, x2: t.x, y2: t.y, t: 0.8, max: 0.8, color: '#ffd84d', w: 6 });
    }
    this.towers = this.towers.filter((o) => !kin.includes(o) && !(o.owner && kin.includes(o.owner)));
    t.invested += st.cost;
    t.paragon = st.degree;
    t.up = [5, 5, 5];
    this.recompute(t);
    this.addFx({ k: 'ring', x: t.x, y: t.y, r: 160, t: 1, max: 1, color: '#ffd84d' });
    this.addFx({ k: 'flash', x: t.x, y: t.y, t: 0.6, max: 0.6, color: '#fff2c0' });
    this.sounds.push('level');
    this.stats.paragons = (this.stats.paragons ?? 0) + 1;
    return true;
  }

  sellValue(t: Tower): number {
    if (t.placedRound === this.round && !this.active && !this.mode.apopalypse) return Math.floor(t.invested);
    return Math.floor(t.invested * (t.stats.sellRate ?? 0.7));
  }

  sell(t: Tower): boolean {
    if (this.mode.chimps || t.summon) return false;
    const v = this.sellValue(t) + Math.floor(t.bank);
    if (!this.mode.sandbox) this.cash += v;
    this.towers = this.towers.filter((x) => x !== t && x.owner !== t);
    this.projs = this.projs.filter((p) => p.owner !== t);
    this.sounds.push('sell');
    return true;
  }

  collectBank(t: Tower) {
    if (t.bank <= 0) return;
    this.cash += Math.floor(t.bank);
    this.stats.cashEarned += Math.floor(t.bank);
    this.addFx({ k: 'text', x: t.x, y: t.y - 20, t: 1, max: 1, text: `+$${Math.floor(t.bank)}`, color: '#ffe14d' });
    t.bank = 0;
    this.sounds.push('cash');
  }

  heroLevelCost(t: Tower): number {
    if (!t.hero || t.level >= 20) return 0;
    return priceOf((heroXpFor(t.level + 1) - t.xp) * 0.6, this.mode.costMul);
  }

  buyHeroLevel(t: Tower): boolean {
    const cost = this.heroLevelCost(t);
    if (!cost || (!this.mode.sandbox && this.cash < cost)) return false;
    if (!this.mode.sandbox) this.cash -= cost;
    t.invested += cost;
    t.xp = heroXpFor(t.level + 1);
    t.level = heroLevel(t.xp);
    this.recompute(t);
    this.heroLevelFx(t);
    return true;
  }

  /** a new hero level shows over the hero itself rather than over the whole screen */
  private heroLevelFx(t: Tower) {
    this.events.push({ k: 'heroLevel', level: t.level });
    this.sounds.push('level');
    this.addFx({ k: 'text', x: t.x, y: t.y - 30, t: 1.6, max: 1.6, text: `Ур. ${t.level}!`, color: '#7fe0ff' });
  }

  // ------------------------------------------------------------------ abilities and powers

  abilities(t: Tower): AbilitySpec[] {
    const out: AbilitySpec[] = [];
    if (t.def && !t.paragon) for (let p = 0; p < 3; p++) for (let k = 0; k < t.up[p]!; k++) {
      const ab = t.def.paths[p]![k]!.ability;
      if (ab) out.push(ab);
    }
    if (t.hero) for (const a of t.hero.abilities) if (t.level >= a.level) out.push(a.spec);
    return out;
  }

  useAbility(t: Tower, ab: AbilitySpec): boolean {
    if ((t.abilityCd[ab.id] ?? 0) > 0) return false;
    t.abilityCd[ab.id] = ab.cooldown * (t.stats.cooldownMul ?? 1) * (this.perks.has('abilities') ? 0.9 : 1);
    this.stats.abilities++;
    for (const fx of ab.fx) this.abilityFx(t, fx);
    this.sounds.push('ability');
    return true;
  }

  private abilityFx(t: Tower, fx: AbilitySpec['fx'][number]) {
    switch (fx.k) {
      case 'rate': {
        const targets = fx.scope === 'self' ? [t] : fx.scope === 'all' ? this.towers : this.towers.filter((o) => (o.x - t.x) ** 2 + (o.y - t.y) ** 2 <= (t.stats.range * t.mod.range + o.size) ** 2);
        for (const o of targets) {
          o.buffT = Math.max(o.buffT, fx.dur);
          o.buffRate = Math.min(o.buffRate, fx.mul);
          o.buffPierce = Math.max(o.buffPierce, fx.pierce ?? 0);
          o.buffDamage = Math.max(o.buffDamage, fx.damage ?? 0);
        }
        this.addFx({ k: 'ring', x: t.x, y: t.y, r: fx.scope === 'self' ? 50 : t.stats.range, t: 0.6, max: 0.6, color: '#ffd84d' });
        break;
      }
      case 'nuke': {
        const list = this.bloons.filter((b) => !b.dead && b.x > -20 && b.x < WORLD_W + 20 && b.y > -20 && b.y < WORLD_H + 20 && (fx.scope === 'screen' || (b.x - t.x) ** 2 + (b.y - t.y) ** 2 <= (t.stats.range * t.mod.range) ** 2));
        for (const b of list) this.hit(b, { damage: b.moab ? fx.damage * (fx.moabMul ?? 1) : fx.damage, type: fx.type, fx: fx.fx, normal: fx.type === 'normal', lead: true, moabAdd: 0, owner: t });
        this.addFx({ k: 'flash', x: t.x, y: t.y, t: 0.5, max: 0.5, color: fx.type === 'cold' ? '#bfeaff' : fx.type === 'plasma' || fx.type === 'energy' ? '#e0f0ff' : '#fff2c0' });
        this.sounds.push('bigboom');
        break;
      }
      case 'snipe': {
        const list = this.bloons.filter((b) => !b.dead && b.x > -20 && b.x < WORLD_W + 20);
        const blimps = list.filter((b) => b.moab);
        const pool = (blimps.length ? blimps : list).sort((a, b) => BLOONS[b.kind].rank - BLOONS[a.kind].rank || b.hp - a.hp);
        for (const b of pool.slice(0, fx.count)) {
          this.addFx({ k: 'line', x: t.x, y: t.y, x2: b.x, y2: b.y, t: 0.25, max: 0.25, color: '#ffb02e', w: 5 });
          this.hit(b, { damage: fx.damage, type: 'normal', fx: fx.fx, normal: true, lead: true, moabAdd: 0, owner: t });
          this.addFx({ k: 'blast', x: b.x, y: b.y, r: 50, t: 0.4, max: 0.4, look: 'boom' });
        }
        this.sounds.push('bigboom');
        break;
      }
      case 'cash':
        this.cash += fx.amount;
        this.addFx({ k: 'text', x: t.x, y: t.y - 24, t: 1.2, max: 1.2, text: `+$${fx.amount}`, color: '#ffe14d' });
        this.sounds.push('cash');
        break;
      case 'lives':
        this.lives += fx.amount;
        this.addFx({ k: 'text', x: t.x, y: t.y - 24, t: 1.2, max: 1.2, text: `+${fx.amount} ❤`, color: '#ff6f8f' });
        break;
      case 'hook': {
        const max = BLOONS[fx.max].rank;
        const pool = this.bloons.filter((b) => !b.dead && b.moab && BLOONS[b.kind].rank <= max && !isBoss(b.kind)).sort((a, b) => BLOONS[b.kind].rank - BLOONS[a.kind].rank);
        for (const b of pool.slice(0, fx.count)) {
          this.addFx({ k: 'hook', x: t.x, y: t.y, x2: b.x, y2: b.y, t: 0.6, max: 0.6 });
          this.damage(b, 1e12, 'normal', true, t, 0, null);
        }
        break;
      }
      case 'missiles': {
        const list = this.bloons.filter((b) => !b.dead && b.x > 0 && b.x < WORLD_W && b.y > 0 && b.y < WORLD_H);
        if (!list.length) break;
        list.sort((a, b) => BLOONS[b.kind].rank - BLOONS[a.kind].rank);
        for (let k = 0; k < fx.count; k++) {
          const b = k < 3 ? list[k % list.length]! : list[Math.floor(Math.random() * list.length)]!;
          this.shells.push({ x0: t.px, y0: t.py, x: b.x, y: b.y, t: -k * 0.05, total: 0.5, blast: fx.spec, owner: t, look: 'missile' });
        }
        break;
      }
      case 'summon':
        this.addSummon(fx.what, t.x, t.y, fx.dur, t, 3);
        if (fx.what === 'sentry') for (let k = 0; k < 3; k++) this.spawnSentry(t, 3, fx.dur);
        break;
      case 'loan':
        this.cash += fx.amount;
        this.debt += fx.amount;
        this.sounds.push('cash');
        break;
      case 'zones':
        for (let k = 0; k < fx.count; k++) {
          const spot = this.trackSpot(t.x, t.y, Math.max(200, t.stats.range * 1.5), 'random') ?? this.trackSpot(t.x, t.y, Infinity, 'random');
          if (spot) this.zones.push({ spec: fx.spec, owner: t, x: spot.x, y: spot.y, t: fx.spec.dur, acc: 0, budget: Infinity });
        }
        break;
    }
  }

  /** powers bought with monkey money; `x, y` = where on the track a trap goes */
  usePower(id: string, x = WORLD_W / 2, y = WORLD_H / 2): boolean {
    if (this.mode.chimps) return false;
    const onTrack = () => {
      let best = { x, y, dd: Infinity };
      for (const tr of this.tracks) {
        for (let i = 0; i < tr.xs.length; i += 2) {
          const dd = (tr.xs[i]! - x) ** 2 + (tr.ys[i]! - y) ** 2;
          if (dd < best.dd) best = { x: tr.xs[i]!, y: tr.ys[i]!, dd };
        }
      }
      return best;
    };
    const owner = (this.powerOwner ??= this.makeTower(null, null, -100, -100, { range: 0, camo: true, attacks: [] }));
    switch (id) {
      case 'spikes': {
        const p = onTrack();
        if (p.dd > 60 * 60) return false;
        const spec = P('spike', { damage: 1, pierce: 20, type: 'normal', speed: 0, life: 9999, stay: true, size: 14, scale: 1.6 });
        this.projs.push({ spec, owner, x: p.x, y: p.y, vx: 0, vy: 0, a: 0, life: 9999, pierce: 20, damage: 1, hits: new Set(), bounce: 0, w: 0, lx: p.x, ly: p.y, landT: 0, tgt: null, normal: true, lead: true, moabAdd: 0, fragged: true, dead: false });
        break;
      }
      case 'glue':
      case 'camo':
      case 'mine': {
        const p = onTrack();
        if (p.dd > 60 * 60) return false;
        const spec: ZoneSpec =
          id === 'glue'
            ? { radius: 26, dur: 9999, tick: 0.05, damage: 0, pierce: 50, type: 'normal', fx: { glue: { factor: 0.4, dur: 12 } }, look: 'glue' }
            : id === 'camo'
              ? { radius: 26, dur: 9999, tick: 0.05, damage: 0, pierce: 50, type: 'normal', fx: { stripCamo: true }, look: 'tar' }
              : { radius: 30, dur: 9999, tick: 0.05, damage: 1000, pierce: 1, type: 'normal', look: 'fire' };
        this.zones.push({ spec, owner, x: p.x, y: p.y, t: 9999, acc: 0, budget: id === 'glue' ? 300 : id === 'camo' ? 500 : 1, power: id });
        break;
      }
      case 'boost':
        this.boostT = 15;
        break;
      case 'cashDrop':
        this.cash += 1000;
        this.addFx({ k: 'text', x, y, t: 1.4, max: 1.4, text: '+$1000', color: '#ffe14d' });
        break;
      case 'storm': {
        const list = this.bloons.filter((b) => !b.dead && b.x > -20 && b.x < WORLD_W + 20 && b.y > -20 && b.y < WORLD_H + 20);
        for (const b of list) this.hit(b, { damage: 1000, type: 'normal', normal: true, lead: true, moabAdd: 0, owner: null });
        this.addFx({ k: 'flash', x: WORLD_W / 2, y: WORLD_H / 2, t: 0.7, max: 0.7, color: '#ffffff' });
        break;
      }
      case 'freeze':
        for (const b of this.bloons) if (!b.dead && !isBoss(b.kind)) b.frozenT = Math.max(b.frozenT, b.moab ? 3 : 6);
        this.addFx({ k: 'flash', x: WORLD_W / 2, y: WORLD_H / 2, t: 0.7, max: 0.7, color: '#bfeaff' });
        break;
      case 'lives':
        this.lives += 25;
        break;
      default:
        return false;
    }
    this.stats.powers++;
    this.sounds.push('ability');
    return true;
  }

  /** continue after a loss: bloons gone, lives back */
  revive() {
    if (this.over !== 'lose') return;
    this.over = null;
    this.lives = Math.max(1, this.mode.lives);
    this.bloons = [];
    this.spawners = [];
    this.active = false;
    this.roundRunning = false;
  }

  // ------------------------------------------------------------------ saving

  /** the game between rounds, enough to continue later */
  serialize(): SavedGame {
    return {
      v: 1,
      map: this.map.id,
      mode: this.mode.id,
      hero: this.heroId,
      round: this.round,
      cash: this.cash,
      lives: this.lives,
      freeplay: this.freeplay,
      debt: this.debt,
      time: this.time,
      stats: { ...this.stats },
      towers: this.towers
        .filter((t) => !t.summon)
        .map((t) => ({
          d: t.def?.id ?? null,
          h: t.hero?.id ?? null,
          x: Math.round(t.x),
          y: Math.round(t.y),
          up: [...t.up],
          pr: t.priority,
          inv: t.invested,
          pops: t.pops,
          earned: t.earned,
          xp: t.xp,
          bank: t.bank,
          tx: t.tx,
          ty: t.ty,
          cd: { ...t.abilityCd },
          pl: t.placedRound,
          pg: t.paragon || undefined,
        })),
      savedAt: Date.now(),
    };
  }

  static restore(s: SavedGame, perks: string[] = []): Sim {
    const sim = new Sim(s.map, s.mode, s.hero, perks);
    sim.round = s.round;
    sim.cash = s.cash;
    sim.lives = s.lives;
    sim.livesAtStart = s.lives;
    sim.freeplay = s.freeplay;
    sim.debt = s.debt;
    sim.time = s.time;
    sim.stats = { ...sim.stats, ...s.stats };
    sim.prepareRound();
    for (const o of s.towers) {
      const def = o.d ? towerDef(o.d) : null;
      const hero = o.h ? heroDef(o.h) : null;
      if (!def && !hero) continue;
      const t = sim.makeTower(def ?? null, hero ?? null, o.x, o.y, def ? def.base() : hero!.stats(1));
      t.up = [o.up[0] ?? 0, o.up[1] ?? 0, o.up[2] ?? 0];
      t.priority = o.pr;
      t.invested = o.inv;
      t.pops = o.pops;
      t.earned = o.earned ?? 0;
      t.xp = o.xp;
      t.level = hero ? heroLevel(o.xp) : 1;
      t.bank = o.bank;
      t.tx = o.tx;
      t.ty = o.ty;
      t.abilityCd = o.cd ?? {};
      t.placedRound = o.pl ?? 0;
      t.paragon = o.pg ?? 0;
      sim.recompute(t);
      sim.towers.push(t);
    }
    if (sim.round > sim.mode.endRound && !sim.freeplay) sim.freeplay = true;
    return sim;
  }
}

export interface SavedGame {
  v: 1;
  map: string;
  mode: string;
  hero: string | null;
  round: number;
  cash: number;
  lives: number;
  freeplay: boolean;
  debt: number;
  time: number;
  stats: Stats;
  towers: {
    d: string | null;
    h: string | null;
    x: number;
    y: number;
    up: number[];
    pr: TargetMode;
    inv: number;
    pops: number;
    earned?: number;
    xp: number;
    bank: number;
    tx: number | null;
    ty: number | null;
    cd?: Record<string, number>;
    pl?: number;
    pg?: number;
  }[];
  savedAt: number;
}

/** turn angle `a` towards `b` by at most `max` radians */
export function turn(a: number, b: number, max: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + Math.max(-max, Math.min(max, d));
}
