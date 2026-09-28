import { type RefObject, useCallback, useEffect, useRef, useState } from 'react';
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

/** The best score of a game; `lower` = fewer is better (moves, milliseconds). */
export function useBest(key: string, lower = false) {
  const [best, setBest] = useState<number>(() => load(`best:${key}`, 0));
  const submit = useCallback(
    (n: number) => {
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
