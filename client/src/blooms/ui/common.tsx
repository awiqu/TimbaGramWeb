import { type ReactNode, useEffect, useState, useSyncExternalStore } from 'react';
import { play, unlockAudio } from '../audio';
import { DIFFICULTIES, MODES } from '../core/modes';
import { getProfile, mm, useProfile } from '../profile';

// ------------------------------------------------------------------ toasts

interface Toast {
  id: number;
  icon: string;
  title: string;
  text?: string;
}
let toasts: Toast[] = [];
let toastId = 0;
const toastListeners = new Set<() => void>();
const emitToasts = () => toastListeners.forEach((l) => l());

export function toast(icon: string, title: string, text?: string) {
  const t = { id: ++toastId, icon, title, text };
  toasts = [...toasts.slice(-3), t];
  emitToasts();
  setTimeout(() => {
    toasts = toasts.filter((x) => x.id !== t.id);
    emitToasts();
  }, 3600);
}

export function Toasts() {
  const list = useSyncExternalStore(
    (l) => {
      toastListeners.add(l);
      return () => toastListeners.delete(l);
    },
    () => toasts,
  );
  return (
    <div className="bl-toasts">
      {list.map((t) => (
        <div key={t.id} className="bl-toast">
          <span className="bl-toast-icon">{t.icon}</span>
          <span>
            <b>{t.title}</b>
            {t.text && <small>{t.text}</small>}
          </span>
        </div>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ bits

export function Btn({
  children,
  onClick,
  kind = 'blue',
  disabled,
  className,
  big,
  title,
}: {
  children: ReactNode;
  onClick?: () => void;
  kind?: 'blue' | 'green' | 'red' | 'yellow' | 'grey' | 'purple';
  disabled?: boolean;
  className?: string;
  big?: boolean;
  title?: string;
}) {
  return (
    <button
      className={`bl-btn ${kind}${big ? ' big' : ''} ${className ?? ''}`}
      disabled={disabled}
      title={title}
      onClick={() => {
        unlockAudio();
        play('click');
        onClick?.();
      }}
    >
      {children}
    </button>
  );
}

export function Modal({ title, children, onClose, wide, className }: { title?: ReactNode; children: ReactNode; onClose?: () => void; wide?: boolean; className?: string }) {
  useEffect(() => {
    if (!onClose) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="bl-modal-back" onPointerDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className={`bl-modal${wide ? ' wide' : ''} ${className ?? ''}`}>
        {(title || onClose) && (
          <div className="bl-modal-head">
            <b>{title}</b>
            {onClose && (
              <button className="bl-x" onClick={onClose} aria-label="Закрыть">
                ✕
              </button>
            )}
          </div>
        )}
        <div className="bl-modal-body">{children}</div>
      </div>
    </div>
  );
}

export function MoneyPill() {
  const p = useProfile();
  return (
    <span className="bl-pill mm" title="Обезьяньи монеты">
      <i>🐵</i>
      {mm(p).toLocaleString('ru-RU')}
    </span>
  );
}

/** medals of a map: one per difficulty, filled when any mode of it was won */
export function MedalRow({ map }: { map: string }) {
  const p = useProfile();
  return (
    <span className="bl-medals">
      {DIFFICULTIES.map((d) => {
        const modes = MODES.filter((m) => m.difficulty === d.id);
        const won = modes.filter((m) => p.medals[`${map}:${m.id}`]).length;
        return (
          <i key={d.id} title={`${d.name}: ${won}/${modes.length}`} style={{ background: won ? d.color : undefined, opacity: won ? 1 : 0.35 }}>
            {won > 1 ? won : ''}
          </i>
        );
      })}
    </span>
  );
}

export const fmt = (n: number) => Math.floor(n).toLocaleString('ru-RU');

/** remembers a small per-device value (open tab, filter) */
export function useLocal<T>(key: string, init: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(`blooms:ui:${key}`);
      return raw ? (JSON.parse(raw) as T) : init;
    } catch {
      return init;
    }
  });
  return [
    v,
    (n: T) => {
      setV(n);
      try {
        localStorage.setItem(`blooms:ui:${key}`, JSON.stringify(n));
      } catch {
        /* no storage */
      }
    },
  ];
}

export const currentMm = () => mm(getProfile());
