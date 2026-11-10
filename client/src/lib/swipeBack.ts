import { type RefObject, useEffect, useRef } from 'react';

/** Where a swipe must not start: sliders, the text field, players, anything that handles horizontal drags itself. */
const IGNORE = 'input, textarea, select, video, audio, canvas, [contenteditable="true"], .voice-wave, .vp-controls, .vp-surface, .recording-bar, .modal-grab, .modal-head, .toggle, [role="slider"], [draggable="true"], .no-swipe';
/** The phone layout: a chat takes the whole screen (the same breakpoint as in global.css) */
const PHONE = '(max-width: 767px)';

const MIN_DISTANCE = 90;
const SETTLE_MS = 380;
const LEAVE_MS = 240;

/** A block that scrolls sideways (a code block, a wide table) keeps its own swipes. */
function scrollsSideways(target: EventTarget | null, root: HTMLElement): boolean {
  for (let el = target as HTMLElement | null; el && el !== root; el = el.parentElement) {
    if (el.scrollWidth > el.clientWidth + 2 && /(auto|scroll)/.test(getComputedStyle(el).overflowX)) return true;
  }
  return false;
}

/**
 * Swipe to the right goes back on a phone, like the back arrow: the screen follows the finger and either
 * leaves or comes back. peekList is only for chat routes; screenKey resets nested menu gestures.
 * A swipe to the left (reply to a message) and vertical scrolling are left alone.
 */
export function useSwipeBack(ref: RefObject<HTMLElement | null>, onBack: () => void, enabled: boolean, peekList = true, screenKey?: string | number) {
  const back = useRef(onBack);
  back.current = onBack;

  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled) return;
    // the whole screen slides (with its wallpaper), and the chat list comes out from under it
    const page = peekList ? el.closest<HTMLElement>('.main') ?? el : el;
    const layout = peekList ? page.closest<HTMLElement>('.layout') : null;
    const sidebar = layout?.querySelector<HTMLElement>('.sidebar') ?? null;
    let s: { x: number; y: number; mode: 'wait' | 'swipe' | 'none'; dx: number } | null = null;
    let cleanTimer: ReturnType<typeof setTimeout> | undefined;
    let shade: HTMLElement | null = null;
    let peeking = false;
    let disposed = false;
    let completing = false;
    let suppressClickUntil = 0;
    let leaveTimer: ReturnType<typeof setTimeout> | undefined;
    let routeFrame = 0;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const leaveMs = reducedMotion ? 0 : LEAVE_MS;

    /** Everything the swipe put on the page and on the list under it goes away. */
    const clean = () => {
      page.style.transition = '';
      page.style.transform = '';
      page.style.boxShadow = '';
      page.style.zIndex = '';
      if (sidebar) {
        sidebar.style.transition = '';
        sidebar.style.transform = '';
      }
      shade?.remove();
      shade = null;
      peeking = false;
      layout?.classList.remove('back-peek');
    };
    const eased = (ms: number, prop: string) => `${prop} ${ms}ms cubic-bezier(0.22, 1, 0.36, 1)`;
    /** the list under the screen: a little to the left and dimmed, and it comes to its place as the screen leaves */
    const underneath = (p: number, animateMs = 0) => {
      if (!sidebar || !shade) return;
      sidebar.style.transition = animateMs ? eased(animateMs, 'transform') : '';
      shade.style.transition = animateMs ? eased(animateMs, 'opacity') : '';
      sidebar.style.transform = `translate3d(${-30 * (1 - p)}px,0,0)`;
      shade.style.opacity = String(0.34 * (1 - p));
    };
    const reset = (animate: boolean) => {
      clearTimeout(cleanTimer);
      if (!animate) return clean();
      page.style.transition = eased(SETTLE_MS, 'transform');
      page.style.transform = '';
      underneath(0, SETTLE_MS);
      cleanTimer = setTimeout(clean, SETTLE_MS);
    };
    // only transforms and opacity change while the finger moves: no style of the chat or of the list is recalculated
    const follow = (dx: number) => {
      clearTimeout(cleanTimer);
      if (!peeking) {
        peeking = true;
        page.style.boxShadow = '-14px 0 36px rgba(0, 0, 0, 0.3)';
        page.style.zIndex = '3';
        if (layout && sidebar) {
          shade = document.createElement('div');
          shade.className = 'back-shade';
          sidebar.appendChild(shade);
          layout.classList.add('back-peek');
        }
      }
      page.style.transition = '';
      page.style.transform = `translate3d(${dx}px,0,0)`;
      underneath(Math.min(1, dx / window.innerWidth));
    };
    /** The route changes a moment after navigate(): the screen stays where it is until the new one is really there. */
    const afterRoute = (done: () => void) => {
      const was = location.pathname + location.search;
      const t0 = performance.now();
      let frames = 0;
      const tick = () => {
        if (disposed) return;
        const gone = !page.isConnected || (layout ? !layout.classList.contains('has-chat') : false);
        const moved = location.pathname + location.search !== was && ++frames > 2;
        if (gone || moved || performance.now() - t0 > 700) done();
        else routeFrame = requestAnimationFrame(tick);
      };
      routeFrame = requestAnimationFrame(tick);
    };

    const onStart = (e: TouchEvent) => {
      if (s?.mode === 'swipe') reset(true);
      s = null;
      if (completing || e.touches.length !== 1 || !window.matchMedia(PHONE).matches) return;
      const target = e.target as HTMLElement | null;
      // Do not dismiss an underlying page when the top sheet/viewer owns the gesture.
      if (target?.closest('.modal') && target.closest('.modal') !== el) return;
      if (target?.closest(IGNORE) || scrollsSideways(target, el)) return;
      const t = e.touches[0]!;
      s = { x: t.clientX, y: t.clientY, mode: 'wait', dx: 0 };
    };

    const onMove = (e: TouchEvent) => {
      if (!s || s.mode === 'none') return;
      if (e.touches.length !== 1) { reset(true); s = null; return; }
      const t = e.touches[0]!;
      const dx = t.clientX - s.x;
      const dy = t.clientY - s.y;
      if (s.mode === 'wait') {
        if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
        s.mode = dx > 0 && dx > Math.abs(dy) * 1.5 ? 'swipe' : 'none';
        if (s.mode === 'none') return;
      }
      suppressClickUntil = performance.now() + 600;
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
        setTimeout(() => delete document.documentElement.dataset.backSwipe, 1200);
        // the screen leaves and the list settles into its place with it, in one motion
        completing = true;
        page.style.transition = eased(leaveMs, 'transform');
        page.style.transform = `translate3d(${window.innerWidth}px,0,0)`;
        underneath(1, leaveMs);
        leaveTimer = setTimeout(() => {
          if (disposed) return;
          back.current();
          if (peekList) afterRoute(() => { completing = false; reset(false); });
          else { completing = false; reset(false); }
        }, leaveMs + 10);
      } else reset(true);
    };

    const onCancel = () => {
      if (s?.mode === 'swipe') reset(true);
      s = null;
    };

    const onClick = (e: MouseEvent) => {
      if (performance.now() < suppressClickUntil) { e.preventDefault(); e.stopPropagation(); }
    };
    el.addEventListener('click', onClick, true);
    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: false });
    el.addEventListener('touchend', onEnd);
    el.addEventListener('touchcancel', onCancel);
    return () => {
      disposed = true;
      clearTimeout(leaveTimer);
      clearTimeout(cleanTimer);
      cancelAnimationFrame(routeFrame);
      el.removeEventListener('click', onClick, true);
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', onEnd);
      el.removeEventListener('touchcancel', onCancel);
      reset(false);
    };
  }, [ref, enabled, peekList, screenKey]);
}
