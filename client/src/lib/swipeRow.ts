import { type RefObject, useEffect, useRef } from 'react';
import { rubber, tick } from './motion';

/** Width of one revealed button. */
export const ACTION_W = 82;
/** A swipe to the right this long pins the chat when the finger lets go. */
const PIN_AT = 78;
/** A swipe to the left this far (share of the row) does the first action at once. */
const FULL_AT = 0.56;
const SETTLE = 'transform 0.42s cubic-bezier(0.22, 1, 0.36, 1)';

/** The row that stands open: only one at a time. */
let openRow: { close: () => void } | null = null;

export interface SwipeRowOptions {
  /** done by a swipe to the right (pin): null when there is nothing to do on that side */
  onRight: (() => void) | null;
  /** how many buttons wait on the right (they are shown by a swipe to the left) */
  rightCount: number;
  /** done by a long swipe to the left (the first button's action) */
  onFullLeft: () => void;
}

/** Things that handle horizontal drags themselves. */
const IGNORE = 'input, textarea, .sw-actions, .sw-pin, .no-swipe';

/**
 * A list row that follows the finger: to the right shows "pin" (a long enough swipe does it), to the left shows
 * buttons that stay open until something else is touched. `el` holds `.sw-front` (the row itself, it moves)
 * and the layers behind it. Phones only: a mouse has no swipe.
 */
export function useSwipeRow(el: RefObject<HTMLElement | null>, options: SwipeRowOptions) {
  const opts = useRef(options);
  opts.current = options;

  useEffect(() => {
    const root = el.current;
    const front = root?.querySelector<HTMLElement>('.sw-front');
    if (!root || !front) return;

    let x = 0;
    let opened = false;
    let swallow = 0;
    let s: { x0: number; y0: number; base: number; mode: 'wait' | 'swipe' | 'none'; t: number; lx: number; v: number } | null = null;
    const handle = { close: () => settle(0) };

    let hideTimer: ReturnType<typeof setTimeout> | undefined;
    const paint = (to: number) => {
      x = to;
      // the layers behind the row are only there while it is away from its place (a hairline of them would show between rows)
      clearTimeout(hideTimer);
      if (to) root.classList.add('sw-live');
      front.style.transform = to ? `translate3d(${to}px,0,0)` : '';
      root.style.setProperty('--sw-r', `${Math.max(0, to)}px`);
      root.style.setProperty('--sw-l', `${Math.max(0, -to)}px`);
      root.classList.toggle('sw-armed-r', to >= PIN_AT && !!opts.current.onRight);
      root.classList.toggle('sw-armed-l', to < 0 && -to >= root.clientWidth * FULL_AT);
    };

    const settle = (to: number) => {
      front.style.transition = SETTLE;
      paint(to);
      opened = to < 0;
      root.classList.toggle('sw-open', opened);
      if (!to) hideTimer = setTimeout(() => root.classList.remove('sw-live'), 460);
      if (opened) {
        if (openRow && openRow !== handle) openRow.close();
        openRow = handle;
        document.addEventListener('touchstart', outside, true);
      } else {
        if (openRow === handle) openRow = null;
        document.removeEventListener('touchstart', outside, true);
      }
    };

    // a touch anywhere else closes the open row
    const outside = (e: TouchEvent) => {
      if (!root.contains(e.target as Node)) settle(0);
    };

    const onStart = (e: TouchEvent) => {
      s = null;
      if (e.touches.length !== 1) return;
      if ((e.target as HTMLElement).closest(IGNORE)) return;
      const t = e.touches[0]!;
      front.style.transition = 'none';
      s = { x0: t.clientX, y0: t.clientY, base: x, mode: 'wait', t: e.timeStamp, lx: t.clientX, v: 0 };
    };

    const onMove = (e: TouchEvent) => {
      if (!s || s.mode === 'none') return;
      const t = e.touches[0]!;
      const dx = t.clientX - s.x0;
      const dy = t.clientY - s.y0;
      if (s.mode === 'wait') {
        if (Math.abs(dx) < 7 && Math.abs(dy) < 7) return;
        s.mode = Math.abs(dx) > Math.abs(dy) * 1.2 ? 'swipe' : 'none';
        if (s.mode === 'none') {
          s = null;
          return;
        }
        root.classList.add('sw-dragging');
        if (openRow && openRow !== handle) openRow.close();
      }
      const dt = e.timeStamp - s.t;
      if (dt > 0) s.v = (t.clientX - s.lx) / dt;
      s.lx = t.clientX;
      s.t = e.timeStamp;
      if (e.cancelable) e.preventDefault();

      const o = opts.current;
      const raw = s.base + dx;
      const openAt = -ACTION_W * o.rightCount;
      let to: number;
      if (raw > 0) to = o.onRight ? (raw <= PIN_AT ? raw : PIN_AT + rubber(raw - PIN_AT, 60)) : rubber(raw, 26);
      else if (o.rightCount === 0) to = -rubber(-raw, 26);
      else if (raw >= openAt) to = raw;
      else to = openAt - rubber(openAt - raw, root.clientWidth * 0.5);
      const wasR = root.classList.contains('sw-armed-r');
      const wasL = root.classList.contains('sw-armed-l');
      paint(to);
      // a small tick when the swipe becomes long enough to act on release
      if ((!wasR && root.classList.contains('sw-armed-r')) || (!wasL && root.classList.contains('sw-armed-l'))) tick();
    };

    const onEnd = () => {
      const cur = s;
      s = null;
      root.classList.remove('sw-dragging');
      if (cur?.mode !== 'swipe') return;
      swallow = Date.now();
      const o = opts.current;
      const flick = cur.v;
      if (x >= PIN_AT && o.onRight) {
        settle(0);
        o.onRight();
      } else if (o.rightCount > 0 && x < 0 && -x >= root.clientWidth * FULL_AT) {
        settle(0);
        o.onFullLeft();
      } else if (o.rightCount > 0 && (flick < -0.5 || (flick <= 0.5 && -x >= ACTION_W * o.rightCount * 0.42))) {
        settle(-ACTION_W * o.rightCount);
      } else settle(0);
    };

    const onCancel = () => {
      if (s?.mode === 'swipe') settle(opened ? -ACTION_W * opts.current.rightCount : 0);
      s = null;
      root.classList.remove('sw-dragging');
    };

    // a tap on an open row only closes it; the click after a swipe is not a tap
    const onClick = (e: MouseEvent) => {
      if (opened || Date.now() - swallow < 350) {
        e.preventDefault();
        e.stopPropagation();
        if (opened) settle(0);
      }
    };

    root.addEventListener('touchstart', onStart, { passive: true });
    root.addEventListener('touchmove', onMove, { passive: false });
    root.addEventListener('touchend', onEnd);
    root.addEventListener('touchcancel', onCancel);
    front.addEventListener('click', onClick, true);
    return () => {
      root.removeEventListener('touchstart', onStart);
      root.removeEventListener('touchmove', onMove);
      root.removeEventListener('touchend', onEnd);
      root.removeEventListener('touchcancel', onCancel);
      front.removeEventListener('click', onClick, true);
      document.removeEventListener('touchstart', outside, true);
      if (openRow === handle) openRow = null;
      clearTimeout(hideTimer);
    };
  }, [el]);
}
