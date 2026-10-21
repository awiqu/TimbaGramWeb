import { scoreGame } from '@timba/shared';
import { type RefObject, useCallback, useEffect, useRef, useState } from 'react';
import { API_BASE, post } from '../../lib/api';
import { useStore } from '../../store';
import { t } from '../../strings';

/**
 * Game progress: written at once to this browser (localStorage, one set per account) and, a moment
 * later, to the server, so it survives a cleared browser or another device. Storage may be
 * unavailable (private mode): the game still works, the server copy then keeps the progress.
 */
const PREFIX = 'tg-game:';
const owner = () => useStore.getState().me?.id ?? 0;
const localKey = (key: string, uid = owner()) => `${PREFIX}${uid}:${key}`;

export function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(localKey(key));
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

/** Saves waiting to go to the server, per account */
const pending = new Map<number, Record<string, unknown>>();
let pushTimer: ReturnType<typeof setTimeout> | undefined;

/**
 * When this device last took the server's saves (the moment the server gave with that answer), per account. The server
 * compares it with the time an admin set a save by hand: progress this device has not seen yet must not bring that back.
 * It moves only when the answer was put into this browser's storage (`syncGames`), never on a plain send: a send does
 * not change what the games read.
 */
const SYNC_PREFIX = 'tg-game-sync:';
const syncedAt = new Map<number, number>();
function sinceOf(uid: number): number {
  const known = syncedAt.get(uid);
  if (known !== undefined) return known;
  try {
    return Number(localStorage.getItem(`${SYNC_PREFIX}${uid}`)) || 0;
  } catch {
    return 0;
  }
}
function markSynced(uid: number, at: number) {
  syncedAt.set(uid, at);
  try {
    localStorage.setItem(`${SYNC_PREFIX}${uid}`, String(at));
  } catch {
    /* no storage: the moment is kept until the page closes */
  }
}

async function sendSaves(saves: Record<string, unknown>, keepalive = false): Promise<{ saves: Record<string, unknown>; at: number } | null> {
  try {
    const res = await fetch(`${API_BASE}/api/games/saves/sync`, {
      method: 'POST',
      credentials: 'include',
      keepalive,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ saves, since: sinceOf(owner()) }),
    });
    return res.ok ? ((await res.json()) as { saves: Record<string, unknown>; at: number }) : null;
  } catch {
    return null;
  }
}

/** Send what waits. `keepalive` lets the request outlive a closing page. */
export function flushSaves(keepalive = false) {
  clearTimeout(pushTimer);
  const uid = owner();
  const saves = pending.get(uid);
  if (!uid || !saves || !Object.keys(saves).length) return;
  pending.delete(uid);
  void sendSaves(saves, keepalive).then((sent) => {
    // not delivered: keep it for the next try, unless something newer was saved meanwhile
    if (!sent) pending.set(uid, { ...saves, ...pending.get(uid) });
  });
}

export function save(key: string, value: unknown) {
  try {
    localStorage.setItem(localKey(key), JSON.stringify(value));
  } catch {
    /* not saved here, the server copy below still is */
  }
  const uid = owner();
  pending.set(uid, { ...pending.get(uid), [key]: value });
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => flushSaves(), 1500);
}

// a closing or hidden page must not take the last result with it
window.addEventListener('pagehide', () => flushSaves(true));
document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && flushSaves(true));

/** Progress saved before saves were per account belongs to the first account that opens the games. */
function adoptLegacy(uid: number) {
  try {
    for (const k of Object.keys(localStorage)) {
      if (!k.startsWith(PREFIX) || /^tg-game:\d+:/.test(k)) continue;
      const mine = localKey(k.slice(PREFIX.length), uid);
      if (localStorage.getItem(mine) === null) localStorage.setItem(mine, localStorage.getItem(k)!);
      localStorage.removeItem(k);
    }
  } catch {
    /* no storage */
  }
}

/**
 * Bring this device and the server together: send everything saved here, take back the best of both.
 * Resolves also when the server is not reachable (the games then run on what is stored here).
 */
export async function syncGames() {
  const uid = owner();
  if (!uid) return;
  adoptLegacy(uid);
  const prefix = localKey('', uid);
  const local: Record<string, unknown> = {};
  try {
    for (const k of Object.keys(localStorage)) {
      if (!k.startsWith(prefix)) continue;
      try {
        local[k.slice(prefix.length)] = JSON.parse(localStorage.getItem(k)!);
      } catch {
        /* a broken value is skipped */
      }
    }
  } catch {
    /* no storage */
  }
  // what waits in memory also counts (it is the only copy when storage is unavailable)
  const queued = pending.get(uid);
  pending.delete(uid);
  const answer = await sendSaves({ ...local, ...queued });
  if (!answer) {
    if (queued) pending.set(uid, { ...queued, ...pending.get(uid) });
    return;
  }
  // the account may have been switched while waiting
  if (owner() !== uid) return;
  try {
    for (const [k, v] of Object.entries(answer.saves)) localStorage.setItem(localKey(k, uid), JSON.stringify(v));
  } catch {
    /* no storage */
  }
  markSynced(uid, answer.at);
}

/** Send a finished game's result to the monthly rating (a game without a rating is skipped; a failure is not worth a message). */
export function postScore(game: string, score: number) {
  const g = scoreGame(game);
  // a result the server would not accept (a zero score) is not worth a request
  if (!g || score < g.min || score > g.max) return;
  post('/api/games/score', { game, score }).catch(() => {});
}

/** The best score of a game; `lower` = fewer is better (moves, milliseconds). Every result also goes to the rating. */
export function useBest(key: string, lower = false) {
  const [best, setBest] = useState<number>(() => load(`best:${key}`, 0));
  const submit = useCallback(
    (n: number) => {
      // the rating keeps a best result per month, so it needs every result, not only a personal record
      postScore(key === '2048' ? 'g2048' : key, n);
      setBest((b) => {
        const better = !b || (lower ? n < b : n > b);
        if (!better) return b;
        save(`best:${key}`, n);
        return n;
      });
    },
    [key, lower],
  );
  return [best, submit] as const;
}

/** A short vibration on a phone for a hit, a crash, a combo (nothing where it is not supported). */
export function buzz(ms: number) {
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* not supported */
  }
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  color: string;
  size: number;
}

/**
 * Sparks for the canvas games: `burst` throws a handful of small squares from a point, `step` moves
 * them (`dt` in frames of 1/60 s, like the games' own loops), `draw` paints them fading out.
 */
export function makeSparks(gravity = 0.12) {
  const list: Spark[] = [];
  return {
    burst(x: number, y: number, color: string, n = 10, speed = 3, size = 3) {
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const v = speed * (0.3 + Math.random() * 0.9);
        const life = 24 + Math.random() * 22;
        list.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - speed * 0.3, life, max: life, color, size: size * (0.6 + Math.random() * 0.8) });
      }
      if (list.length > 220) list.splice(0, list.length - 220);
    },
    step(dt: number) {
      for (let i = list.length - 1; i >= 0; i--) {
        const p = list[i]!;
        p.life -= dt;
        if (p.life <= 0) {
          list.splice(i, 1);
          continue;
        }
        p.vy += gravity * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
      }
    },
    draw(ctx: CanvasRenderingContext2D) {
      for (const p of list) {
        ctx.globalAlpha = Math.max(0, p.life / p.max);
        ctx.fillStyle = p.color;
        ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
      }
      ctx.globalAlpha = 1;
    },
    clear() {
      list.length = 0;
    },
  };
}

export type Dir = 'up' | 'down' | 'left' | 'right';

/** Arrow keys / WASD and swipes on `ref`. */
export function useDirections(ref: RefObject<HTMLElement | null>, onDir: (d: Dir) => void) {
  useEffect(() => {
    const keys: Record<string, Dir> = {
      ArrowUp: 'up',
      ArrowDown: 'down',
      ArrowLeft: 'left',
      ArrowRight: 'right',
      w: 'up',
      s: 'down',
      a: 'left',
      d: 'right',
      ц: 'up',
      ы: 'down',
      ф: 'left',
      в: 'right',
    };
    const onKey = (e: KeyboardEvent) => {
      const d = keys[e.key] ?? keys[e.key.toLowerCase()];
      if (!d) return;
      e.preventDefault();
      onDir(d);
    };
    window.addEventListener('keydown', onKey);
    const el = ref.current;
    let start: { x: number; y: number } | null = null;
    const onStart = (e: TouchEvent) => {
      // the joystick steers by itself; its drags are not swipes
      if ((e.target as Element | null)?.closest?.('.joystick')) return;
      const p = e.touches[0]!;
      start = { x: p.clientX, y: p.clientY };
    };
    const onMove = (e: TouchEvent) => e.preventDefault();
    const onEnd = (e: TouchEvent) => {
      if (!start) return;
      const p = e.changedTouches[0]!;
      const dx = p.clientX - start.x;
      const dy = p.clientY - start.y;
      start = null;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) return;
      onDir(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up');
    };
    el?.addEventListener('touchstart', onStart, { passive: true });
    el?.addEventListener('touchmove', onMove, { passive: false });
    el?.addEventListener('touchend', onEnd);
    return () => {
      window.removeEventListener('keydown', onKey);
      el?.removeEventListener('touchstart', onStart);
      el?.removeEventListener('touchmove', onMove);
      el?.removeEventListener('touchend', onEnd);
    };
  }, [ref, onDir]);
}

export function GameBar({ left, right, onRestart }: { left?: React.ReactNode; right?: React.ReactNode; onRestart?: () => void }) {
  return (
    <div className="game-bar">
      <span>{left}</span>
      <span className="game-bar-right">
        {right}
        {onRestart && (
          <button className="btn small" onClick={onRestart}>
            {t.games.restart}
          </button>
        )}
      </span>
    </div>
  );
}

export const shuffle = <T,>(a: T[]): T[] => {
  const r = [...a];
  for (let i = r.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [r[i], r[j]] = [r[j]!, r[i]!];
  }
  return r;
};

export const rand = (n: number) => Math.floor(Math.random() * n);

/** A button that fires once on press and keeps firing while held (moving pieces, steering). */
export function HoldButton({ onFire, children }: { onFire: () => void; children: React.ReactNode }) {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const fire = useRef(onFire);
  fire.current = onFire;
  const stop = () => clearTimeout(timer.current);
  useEffect(() => stop, []);
  return (
    <button
      onPointerDown={(e) => {
        e.preventDefault();
        fire.current();
        const loop = (delay: number) => {
          timer.current = setTimeout(() => {
            fire.current();
            loop(60);
          }, delay);
        };
        loop(220);
      }}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onContextMenu={(e) => e.preventDefault()}
    >
      {children}
    </button>
  );
}

export interface Stick {
  x: number; // -1…1, right is positive
  y: number; // -1…1, down is positive
}

const KNOB = 52;

/**
 * An on-screen joystick for touch screens: `onMove` gets the knob position on every move (and 0,0 on
 * release), `onDir` gets the four-way direction when it changes. `horizontal` makes it a left/right slider.
 */
export function Joystick({ onMove, onDir, horizontal }: { onMove?: (v: Stick) => void; onDir?: (d: Dir) => void; horizontal?: boolean }) {
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const cb = useRef({ onMove, onDir });
  cb.current = { onMove, onDir };
  const last = useRef<Dir | null>(null);
  const update = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const rx = (r.width - KNOB) / 2;
    const ry = (r.height - KNOB) / 2;
    let x = (e.clientX - r.left - r.width / 2) / rx;
    let y = horizontal ? 0 : (e.clientY - r.top - r.height / 2) / ry;
    const len = Math.hypot(x, y);
    if (len > 1) {
      x /= len;
      y /= len;
    }
    setKnob({ x: x * rx, y: y * ry });
    cb.current.onMove?.({ x, y });
    if (Math.hypot(x, y) > 0.35) {
      const d: Dir = Math.abs(x) > Math.abs(y) ? (x > 0 ? 'right' : 'left') : y > 0 ? 'down' : 'up';
      if (d !== last.current) {
        last.current = d;
        cb.current.onDir?.(d);
      }
    } else last.current = null;
  };
  const release = () => {
    setKnob({ x: 0, y: 0 });
    last.current = null;
    cb.current.onMove?.({ x: 0, y: 0 });
  };
  return (
    <div
      className={`joystick${horizontal ? ' horizontal' : ''}`}
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        update(e);
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) update(e);
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onContextMenu={(e) => e.preventDefault()}
    >
      <i style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }} />
    </div>
  );
}
