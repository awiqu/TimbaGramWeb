import { scoreGame } from '@timba/shared';
import { type RefObject, useCallback, useEffect, useRef, useState } from 'react';
import { post } from '../../lib/api';
import { t } from '../../strings';

/** Game progress lives in this browser only; storage may be unavailable (private mode). */
export function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(`tg-game:${key}`);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function save(key: string, value: unknown) {
  try {
    localStorage.setItem(`tg-game:${key}`, JSON.stringify(value));
  } catch {
    /* not saved, the game still works */
  }
}

/** Send a finished game's result to the monthly rating (a game without a rating is skipped; a failure is not worth a message). */
export function postScore(game: string, score: number) {
  if (!scoreGame(game)) return;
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
