import { type RefObject, useEffect, useRef } from 'react';

/** Where a swipe must not start: sliders, the text field, players, anything that handles horizontal drags itself. */
const IGNORE = 'input, textarea, select, video, audio, canvas, [contenteditable="true"], .voice-wave, .vp-controls, .vp-surface, .recording-bar, .no-swipe';
/** The phone layout: a chat takes the whole screen (the same breakpoint as in global.css) */
const PHONE = '(max-width: 767px)';

const MIN_DISTANCE = 90;
const SETTLE_MS = 380;

/** A block that scrolls sideways (a code block, a wide table) keeps its own swipes. */
function scrollsSideways(target: EventTarget | null, root: HTMLElement): boolean {
  for (let el = target as HTMLElement | null; el && el !== root; el = el.parentElement) {
    if (el.scrollWidth > el.clientWidth + 2 && /(auto|scroll)/.test(getComputedStyle(el).overflowX)) return true;
  }
  return false;
}

/**
 * Swipe to the right closes the chat on a phone, like the back arrow: the screen follows the finger and either
 * leaves or comes back. A swipe to the left (reply to a message) and vertical scrolling are left alone.
 */
export function useSwipeBack(ref: RefObject<HTMLElement | null>, onBack: () => void, enabled: boolean, peekList = true) {
  const back = useRef(onBack);
  back.current = onBack;

  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled) return;
    // the whole screen slides (with its wallpaper), and the chat list comes out from under it
    const page = el.closest<HTMLElement>('.main') ?? el;
    const layout = peekList ? page.closest<HTMLElement>('.layout') : null;
    let s: { x: number; y: number; mode: 'wait' | 'swipe' | 'none'; dx: number } | null = null;
    let cleanTimer: ReturnType<typeof setTimeout> | undefined;

    const clean = () => {
      page.style.transition = '';
      page.style.boxShadow = '';
      page.style.zIndex = '';
      layout?.classList.remove('back-peek');
      layout?.style.removeProperty('--back-p');
    };
    const reset = (animate: boolean) => {
      clearTimeout(cleanTimer);
      page.style.transition = animate ? `transform ${SETTLE_MS}ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow ${SETTLE_MS}ms` : '';
      page.style.transform = '';
      layout?.style.setProperty('--back-p', '0');
      if (animate) cleanTimer = setTimeout(clean, SETTLE_MS);
      else clean();
    };
    const follow = (dx: number) => {
      page.style.transition = '';
      page.style.transform = `translate3d(${dx}px,0,0)`;
      page.style.boxShadow = '-14px 0 36px rgba(0, 0, 0, 0.3)';
      page.style.zIndex = '3';
      if (layout) {
        layout.classList.add('back-peek');
        layout.style.setProperty('--back-p', String(Math.min(1, dx / window.innerWidth)));
      }
    };

    const onStart = (e: TouchEvent) => {
      s = null;
      if (e.touches.length !== 1 || !window.matchMedia(PHONE).matches) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest(IGNORE) || scrollsSideways(target, el)) return;
      const t = e.touches[0]!;
      s = { x: t.clientX, y: t.clientY, mode: 'wait', dx: 0 };
    };

    const onMove = (e: TouchEvent) => {
      if (!s || s.mode === 'none') return;
      const t = e.touches[0]!;
      const dx = t.clientX - s.x;
      const dy = t.clientY - s.y;
      if (s.mode === 'wait') {
        if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
        s.mode = dx > 0 && dx > Math.abs(dy) * 1.5 ? 'swipe' : 'none';
        if (s.mode === 'none') return;
      }
      s.dx = Math.max(0, dx);
      if (e.cancelable) e.preventDefault();
      follow(s.dx);
    };

    const onEnd = () => {
      const cur = s;
      s = null;
      if (cur?.mode !== 'swipe') return;
      if (cur.dx >= Math.min(MIN_DISTANCE, window.innerWidth * 0.3)) {
        // the list under the screen must not fade in again when it takes its place (see the data-back-swipe rule in the CSS)
        document.documentElement.dataset.backSwipe = '1';
        setTimeout(() => delete document.documentElement.dataset.backSwipe, 700);
        page.style.transition = 'transform 0.24s cubic-bezier(0.22, 1, 0.36, 1)';
        page.style.transform = `translate3d(${window.innerWidth}px,0,0)`;
        layout?.style.setProperty('--back-p', '1');
        setTimeout(() => {
          back.current();
          reset(false);
        }, 200);
      } else reset(true);
    };

    const onCancel = () => {
      if (s?.mode === 'swipe') reset(true);
      s = null;
    };

    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: false });
    el.addEventListener('touchend', onEnd);
    el.addEventListener('touchcancel', onCancel);
    return () => {
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', onEnd);
      el.removeEventListener('touchcancel', onCancel);
      reset(false);
    };
  }, [ref, enabled, peekList]);
}
