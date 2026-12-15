import { X } from 'lucide-react';
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useId, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { fileUrl } from '../lib/api';
import { avatarColor, initials } from '../lib/format';
import { useStore } from '../store';
import { t } from '../strings';
import { useSwipeBack } from '../lib/swipeBack';
import { useOverlay } from '../lib/overlay';

/** up to this size (px) an avatar is shown from the 128 px copy */
const SMALL_AVATAR = 64;

export function Avatar({
  id,
  name,
  fileId,
  size = 48,
  online,
  saved,
  onClick,
}: {
  id: number;
  name: string;
  fileId?: string | null;
  size?: number;
  online?: boolean;
  saved?: boolean;
  onClick?: () => void;
}) {
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [fileId]);
  return (
    <div
      className={`avatar${onClick ? ' clickable' : ''}`}
      style={{ width: size, height: size, fontSize: size * 0.38, background: saved ? 'linear-gradient(145deg, color-mix(in srgb, var(--accent) 75%, white), var(--accent))' : `linear-gradient(145deg, color-mix(in srgb, ${avatarColor(id)} 65%, white), ${avatarColor(id)} 45%, color-mix(in srgb, ${avatarColor(id)} 70%, #34317b))` }}
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      aria-label={onClick ? name : undefined}
      onKeyDown={onClick ? (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(); }
      } : undefined}
    >
      {saved ? (
        <svg viewBox="0 0 24 24" width={size * 0.5} height={size * 0.5} fill="#fff">
          <path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1Z" />
        </svg>
      ) : fileId && !broken ? (
        // a small circle gets the small copy (a few KB); the big profile picture gets the full thumbnail
        <img src={fileUrl(fileId, size <= SMALL_AVATAR ? { avatar: true } : { thumb: true })} alt="" decoding="async" onError={() => setBroken(true)} draggable={false} />
      ) : (
        <span>{initials(name)}</span>
      )}
      {online && <i className="online-dot" style={{ width: size * 0.28, height: size * 0.28 }} />}
    </div>
  );
}

export function Modal({
  title,
  onClose,
  children,
  footer,
  wide,
  className,
  dismissible = true,
}: {
  title?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
  className?: string;
  dismissible?: boolean;
}) {
  const titleId = useId();
  const [leaving, setLeaving] = useState(false);
  const leavingRef = useRef(false);
  const canDismiss = useRef(dismissible);
  canDismiss.current = dismissible;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeCb = useRef(onClose);
  closeCb.current = onClose;
  const backdrop = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; t: number; dy: number; vy: number; h0: number; hMax: number; hNat: number; full: boolean; canFull: boolean } | null>(null);
  const [full, setFull] = useState(false);

  // the box fades out before it is gone; a close the parent does on its own just unmounts it
  const requestClose = useCallback((after = 160) => {
    if (leavingRef.current || !canDismiss.current) return;
    leavingRef.current = true;
    setLeaving(true);
    timer.current = setTimeout(() => closeCb.current(), after);
  }, []);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  useOverlay(sheet, requestClose);

  // on a phone the box is a sheet, and its handle (and title) are the grip: pull down to dismiss it,
  // pull up to stretch it over the screen, pull a stretched one down to shrink it back
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearInline = () => {
    const el = sheet.current;
    if (!el) return;
    el.style.height = '';
    el.style.maxHeight = '';
    el.style.transition = '';
    el.style.transform = '';
  };
  /** glide the box to a height (and back from any offset), then keep it there as `full` or not */
  const settle = (height: number, toFull: boolean) => {
    const el = sheet.current;
    if (!el) return;
    el.style.transition = 'height 0.34s var(--ease), transform 0.34s var(--ease)';
    el.style.height = `${height}px`;
    el.style.transform = '';
    settleTimer.current = setTimeout(() => {
      settleTimer.current = null;
      flushSync(() => setFull(toFull));
      clearInline();
    }, 350);
  };
  useEffect(
    () => () => {
      if (settleTimer.current) clearTimeout(settleTimer.current);
    },
    [],
  );

  useSwipeBack(sheet, () => requestClose(), !leaving && dismissible, false);

  const grabDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = sheet.current;
    if (!dismissible || !el || !window.matchMedia('(max-width: 767px)').matches || leavingRef.current || settleTimer.current || (e.target as HTMLElement).closest('button,a,input,textarea,select')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    // the two heights it can have: its own, and the whole screen (measured, the CSS decides what that is)
    const wasFull = el.classList.contains('full');
    const h0 = el.offsetHeight;
    el.classList.toggle('full', !wasFull);
    const other = el.offsetHeight;
    el.classList.toggle('full', wasFull);
    const hMax = Math.max(h0, other);
    const hNat = Math.min(h0, other);
    drag.current = { y: e.clientY, t: performance.now(), dy: 0, vy: 0, h0, hMax, hNat, full: wasFull, canFull: hMax - hNat > 40 };
    el.style.animation = 'none';
    el.style.transition = 'none';
    el.style.maxHeight = 'none';
    if (backdrop.current) backdrop.current.style.animation = 'none';
  };
  const grabMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    const el = sheet.current;
    if (!d || !el) return;
    const now = performance.now();
    const dy = e.clientY - d.y;
    d.vy = (dy - d.dy) / Math.max(1, now - d.t);
    d.dy = dy;
    d.t = now;
    let height = d.h0;
    let down = 0;
    if (d.full) {
      const shrink = Math.min(Math.max(dy, 0), d.hMax - d.hNat);
      height = d.hMax - shrink;
      down = Math.max(0, dy - (d.hMax - d.hNat));
    } else if (dy < 0 && d.canFull) {
      height = Math.min(d.hMax, d.h0 - dy);
    } else down = Math.max(0, dy);
    el.style.height = height === d.h0 && !d.full ? '' : `${height}px`;
    el.style.transform = down ? `translateY(${down}px)` : '';
    if (backdrop.current) backdrop.current.style.opacity = String(1 - Math.min(1, down / (el.offsetHeight || 400)) * 0.9);
  };
  const grabUp = () => {
    const d = drag.current;
    drag.current = null;
    const el = sheet.current;
    if (!d || !el) return;
    if (!canDismiss.current) {
      clearInline();
      if (backdrop.current) backdrop.current.style.opacity = '';
      return;
    }
    const down = d.full ? d.dy - (d.hMax - d.hNat) : d.dy;
    if (down > 90 || d.vy > 0.9 || (!d.full && d.vy > 0.6 && d.dy > 20)) {
      el.style.transition = 'transform 0.22s var(--ease)';
      el.style.transform = 'translateY(100%)';
      if (backdrop.current) {
        backdrop.current.style.transition = 'opacity 0.22s ease';
        backdrop.current.style.opacity = '0';
      }
      leavingRef.current = true;
      timer.current = setTimeout(() => closeCb.current(), 200);
      return;
    }
    if (backdrop.current) {
      backdrop.current.style.transition = 'opacity 0.25s ease';
      backdrop.current.style.opacity = '';
    }
    if (d.full) {
      // a pull down from the stretched box shrinks it, a short one is not enough
      if (d.dy > 40 || (d.dy > 12 && d.vy > 0.4)) settle(d.hNat, false);
      else settle(d.hMax, true);
    } else if (d.canFull && d.dy < 0) {
      if (-d.dy > 50 || d.vy < -0.5) settle(d.hMax, true);
      else settle(d.h0, false);
    } else {
      el.style.transition = 'transform 0.35s var(--spring)';
      el.style.transform = '';
      settleTimer.current = setTimeout(() => {
        settleTimer.current = null;
        clearInline();
      }, 360);
    }
  };
  const grip = { onPointerDown: grabDown, onPointerMove: grabMove, onPointerUp: grabUp, onPointerCancel: () => {
    drag.current = null;
    clearInline();
    if (backdrop.current) backdrop.current.style.opacity = '';
  } };

  return createPortal(
    <div
      ref={backdrop}
      className={`modal-backdrop${leaving ? ' leaving' : ''}`}
      onMouseDown={(e) => e.target === e.currentTarget && requestClose()}
    >
      <div ref={sheet} role="dialog" aria-modal="true" aria-labelledby={title !== undefined ? titleId : undefined} tabIndex={-1} className={`modal${wide ? ' wide' : ''}${full ? ' full' : ''} ${className ?? ''}`}>
        <div className="modal-grab" {...grip}>
          <i />
        </div>
        {title !== undefined && (
          <div className="modal-head" {...grip}>
            <div className="modal-title" id={titleId}>{title}</div>
            <button className="icon-btn" onClick={() => requestClose()} disabled={!dismissible} aria-label={t.common.close}>
              <X size={20} />
            </button>
          </div>
        )}
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

export interface MenuItem {
  label: string;
  icon?: ReactNode;
  danger?: boolean;
  onClick: () => void;
}

export function ContextMenu({
  x,
  y,
  items,
  onClose,
  header,
}: {
  x: number;
  y: number;
  items: MenuItem[];
  onClose: () => void;
  header?: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y, ready: false });
  useSwipeBack(ref, onClose, true, false);
  useOverlay(ref, onClose);
  const openedAt = useRef(Date.now());
  // when a finger or the mouse button was last lifted: right after a long-press the browser fires
  // synthetic mouse events on whatever is under the finger, which is now this backdrop
  const lastUp = useRef(0);
  const closeFromBackdrop = () => {
    const now = Date.now();
    if (now - openedAt.current < 400 || now - lastUp.current < 600) return;
    onClose();
  };
  const place = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    // offset sizes: the opening animation scales the box, which would skew getBoundingClientRect
    const viewport = window.visualViewport;
    const vw = window.visualViewport?.width ?? window.innerWidth;
    const vh = window.visualViewport?.height ?? window.innerHeight;
    const originX = viewport?.offsetLeft ?? 0;
    const originY = viewport?.offsetTop ?? 0;
    const pad = 8;
    // the bottom edge keeps clear of the home indicator and the browser bars
    const island = document.querySelector<HTMLElement>('.sidebar > .tab-bar')?.getBoundingClientRect();
    const limit = originY + vh - 24;
    const bottom = island?.height && island.top > originY + 160
      ? Math.min(limit, island.top - pad) : limit;
    el.style.maxHeight = `${Math.max(0, bottom - originY - pad)}px`;
    const r = { width: el.offsetWidth, height: el.offsetHeight };
    let left = x;
    let top = y;
    if (left + r.width > originX + vw - pad) left = x - r.width;
    left = Math.max(originX + pad, Math.min(left, originX + vw - r.width - pad));
    if (top + r.height > bottom) {
      // no room below the finger: open upwards, or as high as needed
      top = y - r.height >= originY + pad ? y - r.height : bottom - r.height;
    }
    top = Math.max(originY + pad, Math.min(top, bottom - r.height));
    setPos((p) => (p.left === left && p.top === top && p.ready ? p : { left, top, ready: true }));
  }, [x, y]);
  useLayoutEffect(place, [place]);
  // the menu may grow after it opened (reactions, icons loading)
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(place);
    ro.observe(el);
    window.visualViewport?.addEventListener('resize', place);
    window.visualViewport?.addEventListener('scroll', place);
    return () => {
      ro.disconnect();
      window.visualViewport?.removeEventListener('resize', place);
      window.visualViewport?.removeEventListener('scroll', place);
    };
  }, [place]);
  useEffect(() => {
    // phones fire "resize" when the address bar hides or the keyboard moves: only a turn of the screen closes the menu
    const width = window.innerWidth;
    const onResize = () => window.innerWidth !== width && onClose();
    const up = () => {
      lastUp.current = Date.now();
    };
    window.addEventListener('resize', onResize);
    for (const ev of ['touchend', 'touchcancel', 'pointerup', 'mouseup']) window.addEventListener(ev, up, true);
    return () => {
      window.removeEventListener('resize', onResize);
      for (const ev of ['touchend', 'touchcancel', 'pointerup', 'mouseup']) window.removeEventListener(ev, up, true);
    };
  }, [onClose]);
  return createPortal(
    <div
      className="menu-backdrop"
      onMouseDown={(e) => e.target === e.currentTarget && closeFromBackdrop()}
      onTouchStart={(e) => e.target === e.currentTarget && closeFromBackdrop()}
      onContextMenu={(e) => {
        e.preventDefault();
        closeFromBackdrop();
      }}
    >
      <div
        ref={ref}
        role="menu"
        tabIndex={-1}
        className={`ctx-menu${pos.ready ? ' ready' : ''}`}
        style={{ left: pos.left, top: pos.top }}
        onKeyDown={(e) => {
          if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key) || (e.target as HTMLElement).closest('input,textarea,select,[role="slider"]')) return;
          const buttons = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('.ctx-item:not(:disabled)')];
          if (!buttons.length) return;
          e.preventDefault();
          const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
          const next = e.key === 'Home' ? 0 : e.key === 'End' ? buttons.length - 1 : e.key === 'ArrowDown' ? (current + 1) % buttons.length : (current - 1 + buttons.length) % buttons.length;
          buttons[next]?.focus();
        }}
      >
        {header}
        {items.map((it) => (
          <button
            key={it.label}
            role="menuitem"
            className={`ctx-item${it.danger ? ' danger' : ''}`}
            onClick={() => {
              onClose();
              it.onClick();
            }}
          >
            {it.icon}
            <span>{it.label}</span>
          </button>
        ))}
      </div>
    </div>,
    document.body,
  );
}

/** Opens a context menu on right click (desktop) or long-press (touch). */
export function useLongPress(onOpen: (x: number, y: number) => void, delay = 450) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const opened = useRef(0);
  const cancel = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => cancel, []);
  // after a long-press opened the menu, swallow the synthetic mouse/click events that
  // the browser fires on finger release — otherwise they land on the menu backdrop and close it
  const end = (e?: React.TouchEvent) => {
    cancel();
    if (e && Date.now() - opened.current < 1500) e.preventDefault();
  };
  return {
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault();
      if (Date.now() - opened.current < 800) return;
      onOpen(e.clientX, e.clientY);
    },
    onTouchStart: (e: React.TouchEvent) => {
      if (e.touches.length !== 1) { cancel(); return; }
      const touch = e.touches[0]!;
      start.current = { x: touch.clientX, y: touch.clientY };
      cancel();
      timer.current = setTimeout(() => {
        opened.current = Date.now();
        navigator.vibrate?.(15);
        onOpen(start.current!.x, start.current!.y);
      }, delay);
    },
    onTouchMove: (e: React.TouchEvent) => {
      if (e.touches.length !== 1) { cancel(); return; }
      const touch = e.touches[0]!;
      if (start.current && Math.hypot(touch.clientX - start.current.x, touch.clientY - start.current.y) > 10) cancel();
    },
    onTouchEnd: end,
    onTouchCancel: cancel,
  };
}

export function Toasts() {
  const toasts = useStore((s) => s.toasts);
  return (
    <div className="toasts">
      {toasts.map((item) => (
        <div key={item.id} className={`toast ${item.kind}`}>
          {item.text}
        </div>
      ))}
    </div>
  );
}

export function Confirm({
  title,
  text,
  confirmLabel = 'OK',
  danger,
  checkbox,
  onConfirm,
  onClose,
}: {
  title: string;
  text?: ReactNode;
  confirmLabel?: string;
  danger?: boolean;
  checkbox?: string;
  onConfirm: (checked: boolean) => void;
  onClose: () => void;
}) {
  const [checked, setChecked] = useState(false);
  return (
    <Modal
      title={title}
      onClose={onClose}
      className="confirm-modal"
      footer={
        <>
          <button
            className={`btn primary${danger ? ' danger-fill' : ''}`}
            onClick={() => {
              onClose();
              onConfirm(checked);
            }}
          >
            {confirmLabel}
          </button>
          <button className="btn" onClick={onClose}>
            {t.common.cancel}
          </button>
        </>
      }
    >
      {text && <p className="muted-text">{text}</p>}
      {checkbox && (
        <label className="check-row">
          <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
          <span>{checkbox}</span>
        </label>
      )}
    </Modal>
  );
}

export function Spinner({ size = 28 }: { size?: number }) {
  return <div className="spinner" style={{ width: size, height: size }} />;
}

export function Toggle({ checked, onChange, disabled, label }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; label?: string }) {
  return (
    <button
      type="button"
      className={`toggle${checked ? ' on' : ''}`}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      aria-label={label}
      role="switch"
      aria-checked={checked}
    >
      <i />
    </button>
  );
}

export function ProgressRing({ value, size = 44 }: { value: number; size?: number }) {
  const r = size / 2 - 3;
  const c = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} className="progress-ring">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(255,255,255,.3)" strokeWidth="3" />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke="#fff"
        strokeWidth="3"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - Math.max(0.03, value))}
        strokeLinecap="round"
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
      />
    </svg>
  );
}
