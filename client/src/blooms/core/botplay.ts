/** A simple bot that plays a whole game headlessly: used to check the engine and the balance. */
import { MAPS } from './maps';
import { Sim } from './sim';
import { TOWERS } from './towers';
import { STEP, WORLD_H, WORLD_W } from './types';

export interface BotResult {
  map: string;
  mode: string;
  round: number;
  lives: number;
  won: boolean;
  ms: number;
  maxBloons: number;
  maxProjs: number;
  towers: number;
  pops: number;
}

export function botPlay(mapId: string, modeId: string, opts: { seed?: number; maxRounds?: number; picks?: string[]; log?: boolean; cash?: number; freeplay?: boolean } = {}): BotResult {
  const sim = new Sim(mapId, modeId, 'quincy');
  if (opts.cash) sim.cash = opts.cash;
  if (opts.freeplay) sim.freeplay = true;
  const picks = opts.picks ?? ['dart', 'tack', 'bomb', 'ninja', 'wizard', 'sniper', 'super', 'village', 'alch', 'dartling', 'boomerang', 'ice', 'glue', 'druid', 'mortar', 'engineer', 'farm', 'spike', 'heli', 'ace'];
  let rnd = opts.seed ?? 1;
  const rand = () => {
    rnd = (rnd * 16807) % 2147483647;
    return rnd / 2147483647;
  };
  const t0 = performance.now();
  let maxBloons = 0;
  let maxProjs = 0;
  const spend = () => {
    for (let guard = 0; guard < 30; guard++) {
      // upgrade something or place something new
      const want = rand();
      if (want < 0.55 && sim.towers.length > 2) {
        const t = sim.towers[Math.floor(rand() * sim.towers.length)]!;
        if (t.def) {
          const prefer = [Math.floor(rand() * 3), Math.floor(rand() * 3)];
          for (const p of prefer) if (sim.upgrade(t, p)) break;
        }
        continue;
      }
      if (!sim.hasHero) {
        for (let k = 0; k < 40; k++) {
          const x = rand() * WORLD_W;
          const y = rand() * WORLD_H;
          if (sim.place('hero:quincy', x, y)) break;
        }
      }
      const id = picks[Math.floor(rand() * picks.length)]!;
      const def = TOWERS.find((d) => d.id === id)!;
      if (sim.cash < sim.towerCost(def)) continue;
      // the free spot near the track that sees the most of it
      let best: { x: number; y: number; n: number } | null = null;
      const range = Math.min(160, def.base().range);
      for (let k = 0; k < 80; k++) {
        const tr = sim.tracks[Math.floor(rand() * sim.tracks.length)]!;
        const i = Math.floor(rand() * tr.xs.length);
        const ang = rand() * Math.PI * 2;
        const r = 35 + rand() * 50;
        const x = tr.xs[i]! + Math.cos(ang) * r;
        const y = tr.ys[i]! + Math.sin(ang) * r;
        if (!sim.freeSpot(x, y, def.size, !!def.water)) continue;
        let n = 0;
        for (const t2 of sim.tracks) for (let j = 0; j < t2.xs.length; j += 4) if ((t2.xs[j]! - x) ** 2 + (t2.ys[j]! - y) ** 2 < range * range) n++;
        if (!best || n > best.n) best = { x, y, n };
      }
      if (best) sim.place(id, best.x, best.y);
    }
  };
  const maxRounds = opts.maxRounds ?? 999;
  let rounds = 0;
  while (!sim.over && rounds < maxRounds) {
    spend();
    sim.startRound();
    let steps = 0;
    while (sim.roundRunning && !sim.over && steps < 60 * 600) {
      sim.step(STEP);
      steps++;
      maxBloons = Math.max(maxBloons, sim.bloons.length);
      maxProjs = Math.max(maxProjs, sim.projs.length);
      sim.sounds.length = 0;
      sim.events.length = 0;
      // abilities whenever ready
      if (steps % 60 === 0) for (const t of sim.towers) for (const ab of sim.abilities(t)) sim.useAbility(t, ab);
    }
    rounds++;
    if (opts.log) console.log(`round ${sim.round - 1}: lives ${sim.lives}, cash ${Math.round(sim.cash)}, towers ${sim.towers.length}, steps ${steps}`);
  }
  return {
    map: mapId,
    mode: modeId,
    round: sim.round,
    lives: sim.lives,
    won: sim.over === 'win',
    ms: Math.round(performance.now() - t0),
    maxBloons,
    maxProjs,
    towers: sim.towers.length,
    pops: sim.stats.pops,
  };
}

export const ALL_MAPS = MAPS.map((m) => m.id);

export type PlanStep = { place: string; tag: string } | { up: string; path: number; times?: number };

/** a bot that follows a build order like a sensible player: places at the best spots, upgrades in order */
export function planPlay(mapId: string, modeId: string, plan: PlanStep[], opts: { log?: boolean; seed?: number } = {}): BotResult & { stuck: string; leaks: number[] } {
  const sim = new Sim(mapId, modeId, 'quincy');
  const tags = new Map<string, ReturnType<Sim['place']>>();
  let rnd = opts.seed ?? 11;
  const rand = () => {
    rnd = (rnd * 16807) % 2147483647;
    return rnd / 2147483647;
  };
  let step = 0;
  const leaks: number[] = [];
  const t0 = performance.now();
  let maxBloons = 0;
  let maxProjs = 0;
  const bestSpot = (id: string) => {
    const hero = id.startsWith('hero:');
    const def = hero ? null : TOWERS.find((d) => d.id === id)!;
    const size = def?.size ?? 14;
    const range = Math.min(200, def ? (Number.isFinite(def.base().range) ? def.base().range : 150) : 130);
    let best: { x: number; y: number; n: number } | null = null;
    for (let k = 0; k < 400; k++) {
      const x = 20 + rand() * (WORLD_W - 40);
      const y = 20 + rand() * (WORLD_H - 40);
      if (!sim.freeSpot(x, y, size, !!def?.water)) continue;
      let n = 0;
      for (const tr of sim.tracks) for (let j = 0; j < tr.xs.length; j += 4) if ((tr.xs[j]! - x) ** 2 + (tr.ys[j]! - y) ** 2 < range * range) n += 1 + (j / tr.xs.length) * 0.3;
      if (def?.id === 'farm' || def?.id === 'village') n = -n + rand();
      if (!best || n > best.n) best = { x, y, n };
    }
    return best;
  };
  let leakedLast = false;
  let extra = 0;
  const spend = () => {
    // like a player: after a leak, cheap help now instead of saving for the big thing
    if (leakedLast && step < plan.length) {
      const pick = sim.round >= 25 ? 'ninja' : 'dart';
      const def = TOWERS.find((d) => d.id === pick)!;
      if (sim.cash >= sim.towerCost(def) + 100) {
        const spot = bestSpot(pick);
        const t = spot ? sim.place(pick, spot.x, spot.y) : null;
        if (t) {
          extra++;
          sim.upgrade(t, 0);
          sim.upgrade(t, pick === 'ninja' ? 0 : 2);
          sim.upgrade(t, 2);
          leakedLast = false;
        }
      }
    }
    while (step < plan.length) {
      const s = plan[step]!;
      if ('place' in s) {
        const hero = s.place.startsWith('hero:');
        const def = hero ? null : TOWERS.find((d) => d.id === s.place)!;
        const cost = def ? sim.towerCost(def) : 460;
        if (sim.cash < cost) return;
        const spot = bestSpot(s.place);
        const t = spot ? sim.place(s.place, spot.x, spot.y) : null;
        if (!t) {
          step++;
          continue;
        }
        tags.set(s.tag, t);
      } else {
        const t = tags.get(s.up);
        if (!t) {
          step++;
          continue;
        }
        const st = sim.upgradeState(t, s.path);
        if (st.state === 'cash') return;
        if (st.state === 'ok') sim.upgrade(t, s.path);
        if (s.times && s.times > 1) {
          s.times--;
          continue;
        }
      }
      step++;
    }
    // with nothing left in the plan, bank or collect
    for (const t of sim.towers) if (t.bank > 3000) sim.collectBank(t);
  };
  let rounds = 0;
  let stuck = '';
  while (!sim.over && rounds < 300) {
    spend();
    const before = sim.lives;
    sim.startRound();
    let steps = 0;
    while (sim.roundRunning && !sim.over && steps < 60 * 900) {
      sim.step(STEP);
      steps++;
      if (steps % 30 === 0) spend();
      maxBloons = Math.max(maxBloons, sim.bloons.length);
      maxProjs = Math.max(maxProjs, sim.projs.length);
      sim.sounds.length = 0;
      sim.events.length = 0;
      if (steps % 60 === 0) for (const t of sim.towers) for (const ab of sim.abilities(t)) sim.useAbility(t, ab);
    }
    leakedLast = before - sim.lives > 0;
    if (leakedLast) leaks.push(sim.round - 1);
    rounds++;
    if (opts.log) console.log(`r${sim.round - 1} lives ${sim.lives} cash ${Math.round(sim.cash)} earned ${Math.round(sim.stats.cashEarned)} value ${Math.round(sim.towers.reduce((a, t) => a + t.invested, 0))} step ${step}/${plan.length} extra ${extra}`);
  }
  const s = plan[step];
  if (s) stuck = 'place' in s ? `place ${s.place}` : `up ${s.up} ${s.path}`;
  return { map: mapId, mode: modeId, round: sim.round, lives: sim.lives, won: sim.over === 'win', ms: Math.round(performance.now() - t0), maxBloons, maxProjs, towers: sim.towers.length, pops: sim.stats.pops, stuck, leaks };
}
