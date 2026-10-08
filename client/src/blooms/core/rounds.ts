import { BLOON_ORDER } from './bloons';
import type { BloonKind } from './types';

/** a stream of identical bloons inside a round */
export interface Group {
  kind: BloonKind;
  count: number;
  /** seconds between two bloons */
  spacing: number;
  /** seconds from the start of the round */
  start: number;
  camo?: boolean;
  regrow?: boolean;
  fort?: boolean;
}

/**
 * Rounds 1–100. A group is «count kind[+flags] spacing [@start]»; flags: c = camo, r = regrow, f = fortified.
 * After 100 the rounds are generated (freeplay) and the bloons grow faster and tougher.
 */
const ROUNDS: string[] = [
  '20 red 0.9',
  '35 red 0.6',
  '25 red 0.7; 5 blue 0.9 @6',
  '35 red 0.5; 18 blue 0.6 @4',
  '5 red 0.6; 27 blue 0.55 @2',
  '15 red 0.5; 15 blue 0.5 @4; 4 green 0.9 @10',
  '20 red 0.5; 25 blue 0.45 @3; 5 green 0.8 @12',
  '10 red 0.5; 20 blue 0.45 @2; 14 green 0.6 @9',
  '30 green 0.6',
  '102 blue 0.17',
  '10 red 0.4; 10 blue 0.4 @2; 12 green 0.5 @5; 3 yellow 1 @10',
  '15 blue 0.4; 10 green 0.5 @4; 5 yellow 0.8 @9',
  '50 blue 0.25; 23 green 0.4 @6',
  '49 red 0.2; 15 blue 0.35 @4; 10 green 0.5 @8; 9 yellow 0.7 @12',
  '20 red 0.3; 15 green 0.4 @3; 12 yellow 0.6 @8; 5 pink 1 @14',
  '20 green 0.4; 8 yellow 0.6 @6',
  '8 yellow+r 0.9',
  '80 green 0.2',
  '10 green 0.4; 4 yellow 0.7 @4; 5 yellow+r 0.8 @8; 7 pink 0.8 @12',
  '6 black 1.2',
  '40 yellow 0.3; 14 pink 0.6 @8',
  '16 white 0.8',
  '7 black 0.9; 7 white 0.9 @3',
  '1 green+c 1; 20 blue 0.4 @2',
  '31 yellow+r 0.4; 10 purple 0.9 @9',
  '23 pink 0.4; 4 zebra 1.2 @8',
  '100 red 0.08; 60 blue 0.15 @5; 45 green 0.2 @10; 45 yellow 0.25 @15',
  '6 lead 1.5',
  '50 yellow 0.25; 15 pink+r 0.6 @8',
  '9 lead 1.2',
  '8 black 0.6; 8 white 0.6 @3; 8 zebra+r 0.9 @7',
  '25 black 0.35; 30 white 0.35 @6; 6 purple 1 @14',
  '20 yellow+c 0.4; 13 pink+c 0.6 @7',
  '160 yellow 0.1; 6 zebra 1 @10',
  '35 pink 0.3; 30 black 0.3 @6; 25 white 0.3 @12; 5 rainbow 1.2 @18',
  '81 pink 0.18; 15 purple 0.5 @10',
  '20 black 0.3; 20 white 0.3 @3; 7 white+c 0.8 @9; 15 zebra 0.6 @12; 17 lead 0.6 @18',
  '42 pink 0.2; 17 white 0.4 @6; 8 lead 0.9 @10; 2 ceramic 2 @16',
  '10 black 0.4; 10 white 0.4 @3; 14 zebra 0.5 @7; 12 rainbow 0.8 @13; 2 ceramic+r 2 @22',
  '6 rainbow 0.8; 1 moab 1 @8',
  '60 black 0.18; 60 zebra 0.22 @6',
  '6 rainbow+r 1; 2 moab 6 @6',
  '10 rainbow 0.6; 7 ceramic 1.1 @6',
  '40 zebra+r 0.3; 20 black+c 0.5 @8',
  '30 lead 0.5; 3 moab 5 @6',
  '15 ceramic 0.7; 1 moab 1 @12; 20 rainbow 0.4 @14',
  '70 pink+c 0.15; 12 ceramic 0.9 @6',
  '120 pink 0.1; 30 rainbow 0.4 @6; 2 moab 4 @14',
  '343 green 0.04; 20 zebra 0.35 @5; 20 rainbow 0.45 @10; 18 ceramic+r 0.7 @15',
  '20 red 0.15; 8 lead 0.5 @2; 20 ceramic 0.55 @5; 2 moab 5 @14',
  '10 rainbow+c 0.6; 20 ceramic 0.7 @5',
  '25 ceramic+r 0.5; 2 moab 4 @10',
  '80 pink+c 0.12; 3 moab 3 @8',
  '35 ceramic 0.45; 2 moab 4 @12',
  '45 ceramic 0.4; 1 moab+f 1 @16',
  '40 rainbow+r 0.25; 4 moab 3 @8',
  '4 moab 2.5; 40 rainbow 0.3 @3; 10 ceramic+c 0.6 @10',
  '29 ceramic+r 0.45; 50 lead 0.25 @6',
  '50 lead 0.25; 30 ceramic 0.4 @6; 2 moab 4 @14',
  '1 bfb 1; 20 ceramic 0.5 @4',
  '150 zebra+c 0.08; 5 moab 2 @6',
  '25 ceramic+f 0.5; 6 moab 2.5 @8',
  '75 lead 0.15; 120 ceramic 0.12 @6',
  '9 moab 1.5',
  '2 bfb 7; 12 ceramic+cr 0.7 @4',
  '3 bfb 6; 6 moab 2 @10',
  '15 rainbow+c 0.3; 50 ceramic 0.3 @4; 4 moab 2 @12',
  '4 moab 2; 1 bfb 1 @8; 30 ceramic+f 0.4 @12',
  '50 ceramic+cr 0.3; 3 moab 2 @12',
  '200 rainbow 0.05; 4 moab+f 3 @8',
  '8 moab 1.5; 25 ceramic+c 0.4 @6',
  '2 bfb 4; 25 ceramic+f 0.4 @5; 4 moab 2 @12',
  '12 moab 1.2',
  '100 ceramic+r 0.15; 3 bfb 5 @6',
  '4 bfb 4; 50 ceramic 0.25 @4; 8 moab 1.5 @14',
  '50 ceramic+cf 0.3; 6 moab+f 2 @10',
  '3 bfb 4; 20 moab 1 @8',
  '8 bfb 3; 90 ceramic+r 0.15 @4',
  '6 bfb 3; 50 rainbow+c 0.2 @4; 10 moab+f 1.4 @12',
  '2 zomg 8; 30 ceramic+f 0.3 @4',
  '10 bfb 2.5; 20 moab 0.9 @6',
  '40 ceramic+cf 0.25; 20 moab 0.9 @4; 4 bfb+f 4 @14',
  '30 moab+f 0.8; 3 bfb 4 @10',
  '70 ceramic+f 0.18; 10 bfb 2.2 @6',
  '6 zomg 5; 20 moab+f 0.8 @10',
  '20 bfb 1.5; 40 ceramic+cr 0.2 @6',
  '15 moab+cf 0.8; 6 bfb+f 2.5 @6; 2 zomg 6 @14',
  '30 bfb 1; 30 moab 0.6 @8',
  '14 ddt 1.2; 100 ceramic+f 0.12 @6',
  '6 ddt 1; 3 zomg+f 6 @6; 40 moab 0.6 @12',
  '20 bfb+f 1.2; 30 ddt 0.8 @8',
  '6 zomg+f 4; 60 moab 0.4 @6',
  '30 ddt 0.6; 10 bfb+f 1.5 @6; 4 zomg 5 @14',
  '200 ceramic+cfr 0.06; 20 bfb 1 @6; 8 zomg+f 3 @14',
  '40 ddt 0.5; 12 zomg 2.5 @8',
  '30 bfb+f 0.8; 50 ddt 0.4 @6; 6 zomg+f 3 @16',
  '10 zomg+f 2; 60 ddt 0.3 @6; 40 bfb 0.6 @12',
  '20 zomg 1.4; 80 ddt+f 0.25 @6; 60 bfb+f 0.4 @14',
  '30 zomg+f 1; 100 ddt+f 0.2 @6; 80 bfb+f 0.3 @14',
  '1 bad 1; 20 ddt 0.5 @10',
];

const parsed = new Map<number, Group[]>();

function parse(src: string): Group[] {
  return src.split(';').map((part) => {
    const m = /^\s*(\d+)\s+([a-z]+)(?:\+([crf]+))?\s+([\d.]+)(?:\s+@([\d.]+))?\s*$/.exec(part);
    if (!m) throw new Error(`bad round group: ${part}`);
    const flags = m[3] ?? '';
    return {
      count: Number(m[1]),
      kind: m[2] as BloonKind,
      spacing: Number(m[4]),
      start: Number(m[5] ?? 0),
      camo: flags.includes('c'),
      regrow: flags.includes('r'),
      fort: flags.includes('f'),
    };
  });
}

/** a deterministic random generator per round, so a freeplay round is the same every time */
function rng(seed: number) {
  let s = (seed * 2654435761) >>> 0 || 7;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 100000) / 100000;
  };
}

/** Freeplay: a budget of blimps and ceramics that grows each round, in a few streams. */
function freeplay(round: number): Group[] {
  const r = rng(round);
  const out: Group[] = [];
  const level = round - 100;
  const pool: BloonKind[] = ['ceramic', 'moab', 'bfb', 'zomg', 'ddt'];
  if (round % 10 === 0) out.push({ kind: 'bad', count: 1 + Math.floor(level / 30), spacing: 6, start: 4, fort: level > 20 });
  const streams = 3 + Math.min(4, Math.floor(level / 15));
  for (let i = 0; i < streams; i++) {
    const kind = pool[Math.floor(r() * pool.length)]!;
    const base = kind === 'ceramic' ? 60 : kind === 'moab' ? 25 : kind === 'bfb' ? 10 : kind === 'ddt' ? 20 : 4;
    const count = Math.round(base * (1 + level / 25) * (0.6 + r() * 0.8));
    out.push({
      kind,
      count,
      spacing: Math.max(0.05, (kind === 'ceramic' ? 0.2 : kind === 'zomg' ? 2.5 : 0.8) / (1 + level / 50)),
      start: i * 5 * r(),
      camo: r() < 0.3,
      regrow: kind === 'ceramic' && r() < 0.5,
      fort: r() < Math.min(0.9, 0.3 + level / 60),
    });
  }
  return out;
}

export function roundGroups(round: number): Group[] {
  const hit = parsed.get(round);
  if (hit) return hit;
  const groups = round <= ROUNDS.length ? parse(ROUNDS[round - 1]!) : freeplay(round);
  parsed.set(round, groups);
  return groups;
}

/** how long it takes for the last bloon of the round to appear */
export const roundLength = (round: number) => Math.max(...roundGroups(round).map((g) => g.start + g.spacing * (g.count - 1)));

/** blimps go faster after round 80 and get tougher after 100 (and much tougher later on) */
export function freeplaySpeed(round: number): number {
  if (round <= 80) return 1;
  if (round <= 100) return 1 + (round - 80) * 0.02;
  if (round <= 150) return 1.4 + (round - 100) * 0.02;
  return Math.min(5, 2.4 + (round - 150) * 0.05);
}

export function freeplayHp(round: number): number {
  if (round <= 80) return 1;
  if (round <= 100) return 1 + (round - 80) * 0.02;
  if (round <= 124) return 1.4 + (round - 100) * 0.05;
  if (round <= 150) return 2.6 + (round - 124) * 0.15;
  if (round <= 250) return 6.5 + (round - 150) * 0.35;
  return 41.5 + (round - 250) * 1;
}

/** a short summary for «what comes next»: kinds with counts, strongest first */
export function roundPreview(round: number): { kind: BloonKind; count: number; camo: boolean; regrow: boolean; fort: boolean }[] {
  const map = new Map<string, { kind: BloonKind; count: number; camo: boolean; regrow: boolean; fort: boolean }>();
  for (const g of roundGroups(round)) {
    const key = `${g.kind}${g.camo ? 'c' : ''}${g.regrow ? 'r' : ''}${g.fort ? 'f' : ''}`;
    const e = map.get(key);
    if (e) e.count += g.count;
    else map.set(key, { kind: g.kind, count: g.count, camo: !!g.camo, regrow: !!g.regrow, fort: !!g.fort });
  }
  return [...map.values()].sort((a, b) => BLOON_ORDER.indexOf(b.kind) - BLOON_ORDER.indexOf(a.kind));
}

export const ROUND_COUNT = ROUNDS.length;

/** bloons worth a warning the first time they come */
const THREATS: BloonKind[] = ['lead', 'purple', 'ceramic', 'moab', 'bfb', 'zomg', 'ddt', 'bad'];

function features(round: number): Set<string> {
  const out = new Set<string>();
  for (const g of roundGroups(round)) {
    if (THREATS.includes(g.kind)) out.add(g.kind);
    if (g.camo) out.add('camo');
    if (g.regrow) out.add('regrow');
    if (g.fort) out.add('fort');
  }
  return out;
}

/** what a round brings that no round before it had: the first lead, the first M.O.A.B., the first camo… */
export function newThreats(round: number): string[] {
  if (round < 2 || round > ROUNDS.length) return [];
  const seen = new Set<string>();
  for (let r = 1; r < round; r++) for (const f of features(r)) seen.add(f);
  return [...features(round)].filter((f) => !seen.has(f));
}
