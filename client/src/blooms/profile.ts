import { useSyncExternalStore } from 'react';
import { setCustomMaps } from './core/maps';
import type { SavedGame } from './core/sim';
import type { MapDef } from './core/types';
import { ACHIEVEMENTS, type AchDef, type AchProgress, playerLevel } from './meta';

/**
 * The player's progress: experience, monkey money, medals, heroes, powers, saved games. It is kept in
 * this browser and on the server (one copy per unlocked browser). Two copies are merged so that nothing
 * goes backwards: counters take the bigger value, sets are united, a saved game takes the newer one.
 */

export interface Settings {
  sound: boolean;
  music: boolean;
  autoStart: boolean;
  autoCollect: boolean;
  ranges: boolean;
  speed: 1 | 2 | 3;
  lowFx: boolean;
}

export type SaveSlot = SavedGame | { deleted: true; savedAt: number };
export type MapSlot = { def: MapDef; savedAt: number } | { deleted: true; savedAt: number };

export interface Profile {
  v: 1;
  xp: number;
  mmEarned: number;
  mmSpent: number;
  medals: Record<string, number>;
  ach: Record<string, number>;
  heroes: Record<string, number>;
  hero: string;
  powersBought: Record<string, number>;
  powersUsed: Record<string, number>;
  stats: Record<string, number>;
  tier5: Record<string, number>;
  settings: Settings;
  settingsAt: number;
  saves: Record<string, SaveSlot>;
  tutorial: number;
  /** monkey knowledge: perks learned */
  knowledge: Record<string, number>;
  /** daily challenges won, by date */
  daily: Record<string, number>;
  /** the last day the game was opened and how many days in a row */
  visit: string;
  streak: number;
  /** maps drawn in the editor */
  customMaps: Record<string, MapSlot>;
}

const KEY = 'blooms:profile';

export const fresh = (): Profile => ({
  v: 1,
  xp: 0,
  mmEarned: 100,
  mmSpent: 0,
  medals: {},
  ach: {},
  heroes: { quincy: 1 },
  hero: 'quincy',
  powersBought: {},
  powersUsed: {},
  stats: {},
  tier5: {},
  settings: { sound: true, music: false, autoStart: false, autoCollect: true, ranges: false, speed: 1, lowFx: false },
  settingsAt: 0,
  saves: {},
  tutorial: 0,
  knowledge: {},
  daily: {},
  visit: '',
  streak: 0,
  customMaps: {},
});

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const rec = (v: unknown): Record<string, number> => {
  if (!v || typeof v !== 'object') return {};
  const out: Record<string, number> = {};
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) if (typeof x === 'number' && Number.isFinite(x)) out[k] = x;
  return out;
};

/** anything that came from storage or the server, made safe to use */
export function sanitize(raw: unknown): Profile {
  const f = fresh();
  if (!raw || typeof raw !== 'object') return f;
  const r = raw as Partial<Profile>;
  const settings = { ...f.settings, ...(r.settings && typeof r.settings === 'object' ? r.settings : {}) };
  const saves: Record<string, SaveSlot> = {};
  if (r.saves && typeof r.saves === 'object') {
    for (const [k, s] of Object.entries(r.saves)) if (s && typeof s === 'object' && typeof (s as SaveSlot).savedAt === 'number') saves[k] = s as SaveSlot;
  }
  return {
    v: 1,
    xp: num(r.xp),
    mmEarned: Math.max(num(r.mmEarned), f.mmEarned),
    mmSpent: num(r.mmSpent),
    medals: rec(r.medals),
    ach: rec(r.ach),
    heroes: { ...rec(r.heroes), quincy: 1 },
    hero: typeof r.hero === 'string' ? r.hero : 'quincy',
    powersBought: rec(r.powersBought),
    powersUsed: rec(r.powersUsed),
    stats: rec(r.stats),
    tier5: rec(r.tier5),
    settings,
    settingsAt: num(r.settingsAt),
    saves,
    tutorial: num(r.tutorial),
    knowledge: rec(r.knowledge),
    daily: rec(r.daily),
    visit: typeof r.visit === 'string' ? r.visit : '',
    streak: num(r.streak),
    customMaps: cleanMaps(r.customMaps),
  };
}

const isPt = (p: unknown) => Array.isArray(p) && p.length === 2 && p.every((n) => typeof n === 'number' && Number.isFinite(n));

/** a drawn map from storage: anything malformed is dropped rather than crashing the game */
function cleanMaps(raw: unknown): Record<string, MapSlot> {
  const out: Record<string, MapSlot> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [id, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!v || typeof v !== 'object' || typeof (v as MapSlot).savedAt !== 'number') continue;
    const slot = v as MapSlot;
    if ('deleted' in slot) {
      out[id] = { deleted: true, savedAt: slot.savedAt };
      continue;
    }
    const d = slot.def;
    if (!d || typeof d.name !== 'string' || !Array.isArray(d.paths) || !d.paths.length) continue;
    if (!d.paths.every((p) => Array.isArray(p) && p.length >= 2 && p.every(isPt))) continue;
    out[id] = {
      savedAt: slot.savedAt,
      def: {
        id,
        name: d.name.slice(0, 40),
        tier: 'intermediate',
        theme: d.theme in THEME_IDS ? d.theme : 'meadow',
        paths: d.paths,
        water: Array.isArray(d.water) ? d.water.filter((w) => Array.isArray(w) && w.length >= 3 && w.every(isPt)) : [],
        blockers: Array.isArray(d.blockers) ? d.blockers.filter((b) => b && typeof b.x === 'number' && typeof b.y === 'number' && typeof b.r === 'number') : [],
      },
    };
  }
  return out;
}
const THEME_IDS = { meadow: 1, autumn: 1, snow: 1, desert: 1, lava: 1, beach: 1, night: 1, candy: 1 } as const;

/** the drawn maps the game can play */
export const liveMaps = (p: Profile): MapDef[] =>
  Object.values(p.customMaps)
    .filter((s): s is { def: MapDef; savedAt: number } => !('deleted' in s))
    .map((s) => s.def);

const maxRec = (a: Record<string, number>, b: Record<string, number>) => {
  const out = { ...a };
  for (const [k, v] of Object.entries(b)) out[k] = Math.max(out[k] ?? 0, v);
  return out;
};

export function merge(a: Profile, b: Profile): Profile {
  const newer = b.settingsAt > a.settingsAt ? b : a;
  const saves: Record<string, SaveSlot> = { ...a.saves };
  for (const [k, s] of Object.entries(b.saves)) if (!saves[k] || s.savedAt > saves[k]!.savedAt) saves[k] = s;
  return {
    v: 1,
    xp: Math.max(a.xp, b.xp),
    mmEarned: Math.max(a.mmEarned, b.mmEarned),
    mmSpent: Math.max(a.mmSpent, b.mmSpent),
    medals: maxRec(a.medals, b.medals),
    ach: maxRec(a.ach, b.ach),
    heroes: maxRec(a.heroes, b.heroes),
    hero: newer.hero,
    powersBought: maxRec(a.powersBought, b.powersBought),
    powersUsed: maxRec(a.powersUsed, b.powersUsed),
    stats: maxRec(a.stats, b.stats),
    tier5: maxRec(a.tier5, b.tier5),
    settings: newer.settings,
    settingsAt: newer.settingsAt,
    saves,
    tutorial: Math.max(a.tutorial, b.tutorial),
    knowledge: maxRec(a.knowledge, b.knowledge),
    daily: maxRec(a.daily, b.daily),
    visit: a.visit > b.visit ? a.visit : b.visit,
    streak: a.visit > b.visit ? a.streak : a.visit < b.visit ? b.streak : Math.max(a.streak, b.streak),
    customMaps: newerSlots(a.customMaps, b.customMaps),
  };
}

const newerSlots = <T extends { savedAt: number }>(a: Record<string, T>, b: Record<string, T>): Record<string, T> => {
  const out = { ...a };
  for (const [k, v] of Object.entries(b)) if (!out[k] || v.savedAt > out[k]!.savedAt) out[k] = v;
  return out;
};

function loadLocal(): Profile {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? sanitize(JSON.parse(raw)) : fresh();
  } catch {
    return fresh();
  }
}

function saveLocal(p: Profile) {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* private mode: the server copy keeps it */
  }
}

let profile: Profile = fresh();
const listeners = new Set<() => void>();
let pushTimer: ReturnType<typeof setTimeout> | undefined;
let dirty = false;

async function push(keepalive = false) {
  clearTimeout(pushTimer);
  if (!dirty) return;
  dirty = false;
  try {
    const res = await fetch('/api/secret/blooms/save', {
      method: 'PUT',
      credentials: 'include',
      keepalive,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ save: profile }),
    });
    if (!res.ok) dirty = true;
  } catch {
    dirty = true;
  }
}

/** called once with what the server had: both copies become one */
export function initProfile(server: unknown) {
  const local = loadLocal();
  profile = server ? merge(local, sanitize(server)) : local;
  setCustomMaps(liveMaps(profile));
  saveLocal(profile);
  dirty = true;
  void push();
  window.addEventListener('pagehide', () => void push(true));
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && void push(true));
}

export const getProfile = () => profile;

/** the code of this browser's progress, for another browser */
export async function progressCode(): Promise<string | null> {
  try {
    const r = await fetch('/api/secret/blooms/code', { credentials: 'include' });
    return r.ok ? ((await r.json()) as { code: string }).code : null;
  } catch {
    return null;
  }
}

/** join the progress of another browser: both become one, kept under its code from now on */
export async function linkProgress(code: string): Promise<string | null> {
  try {
    const r = await fetch('/api/secret/blooms/link', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    });
    const d = (await r.json().catch(() => ({}))) as { ok?: boolean; save?: unknown; message?: string };
    if (!r.ok || !d.ok) return d.message ?? 'Не получилось';
    const merged = merge(profile, sanitize(d.save));
    profile = merged;
    setCustomMaps(liveMaps(profile));
    saveLocal(profile);
    dirty = true;
    void push();
    listeners.forEach((l) => l());
    return null;
  } catch {
    return 'Нет связи с сервером';
  }
}

/** change the profile: kept here at once, on the server a moment later */
export function update(fn: (p: Profile) => void) {
  const next = structuredClone(profile);
  fn(next);
  profile = next;
  setCustomMaps(liveMaps(profile));
  saveLocal(profile);
  dirty = true;
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => void push(), 2000);
  listeners.forEach((l) => l());
}

export function useProfile(): Profile {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => profile,
  );
}

export const mm = (p: Profile) => Math.max(0, Math.floor(p.mmEarned - p.mmSpent));

/** a point of knowledge for every level after the first */
export const perkPoints = (p: Profile) => Math.max(0, playerLevel(p.xp) - 1 - Object.keys(p.knowledge).length);

/** where a game is kept: one slot per map, one more for the daily challenge */
export const slotOf = (map: string, mode: string) => (mode.startsWith('daily:') ? 'daily' : map);
export const powerCount = (p: Profile, id: string) => Math.max(0, (p.powersBought[id] ?? 0) - (p.powersUsed[id] ?? 0));

export function changeSettings(fn: (s: Settings) => void) {
  update((p) => {
    fn(p.settings);
    p.settingsAt = Date.now();
  });
}

export function liveSave(p: Profile, map: string): SavedGame | null {
  const s = p.saves[map];
  return s && !('deleted' in s) ? s : null;
}

/** the first visit of a day pays monkey money, more for days in a row; returns what was paid */
export function dailyVisit(today: string): { gain: number; streak: number } | null {
  if (profile.visit === today) return null;
  const y = new Date(`${today}T12:00:00`);
  y.setDate(y.getDate() - 1);
  const yesterday = `${y.getFullYear()}-${String(y.getMonth() + 1).padStart(2, '0')}-${String(y.getDate()).padStart(2, '0')}`;
  const streak = profile.visit === yesterday ? profile.streak + 1 : 1;
  const gain = 20 + 5 * Math.min(streak - 1, 10);
  update((q) => {
    q.visit = today;
    q.streak = streak;
    q.mmEarned += gain;
  });
  return { gain, streak };
}

/** check every achievement; the new ones pay monkey money and are returned for a message */
/** what the achievements are judged by */
export const achProgress = (p: Profile): AchProgress => ({
  pops: p.stats.pops ?? 0,
  wins: p.stats.wins ?? 0,
  medals: p.medals,
  tier5: p.tier5,
  heroes: p.heroes,
  stats: p.stats,
  level: playerLevel(p.xp),
});

export function checkAchievements(): AchDef[] {
  const p = profile;
  const progress = achProgress(p);
  const fresh = ACHIEVEMENTS.filter((a) => !p.ach[a.id] && a.done(progress));
  if (fresh.length)
    update((q) => {
      for (const a of fresh) {
        q.ach[a.id] = Date.now();
        q.mmEarned += a.reward;
      }
    });
  return fresh;
}
