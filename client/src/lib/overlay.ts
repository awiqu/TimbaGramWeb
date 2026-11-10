import { type RefObject, useEffect, useRef } from 'react';

const FOCUSABLE = 'button:not(:disabled), a[href], input:not(:disabled), textarea:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])';

/** Shared portal focus ownership; menus sit above dialogs in the visual stack. */
export function useOverlay(ref: RefObject<HTMLElement | null>, onEscape: () => void) {
  const close = useRef(onEscape);
  close.current = onEscape;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const isTop = () => {
      // The media viewer is above ordinary dialogs; forwarding dialogs can sit above it.
      // Read the actual stacking layers so an underlying focus trap cannot steal its controls.
      const layers = [...document.querySelectorAll<HTMLElement>('.modal-backdrop, .menu-backdrop, .viewer')];
      layers.sort((a, b) => (Number(getComputedStyle(a).zIndex) || 0) - (Number(getComputedStyle(b).zIndex) || 0));
      return layers.at(-1) === el.closest('.modal-backdrop, .menu-backdrop');
    };
    const targets = () => [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(target => target.tabIndex >= 0 && target.getClientRects().length > 0 && getComputedStyle(target).visibility !== 'hidden');
    const focus = () => (targets()[0] ?? el).focus({ preventScroll: true });
    if (isTop() && !el.contains(document.activeElement)) focus();
    const onKey = (event: KeyboardEvent) => {
      if (!isTop()) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        close.current();
      } else if (event.key === 'Tab') {
        const items = targets();
        const index = items.indexOf(document.activeElement as HTMLElement);
        if (!items.length || index < 0 || (!event.shiftKey && index === items.length - 1) || (event.shiftKey && index === 0)) {
          event.preventDefault();
          (event.shiftKey ? items.at(-1) ?? el : items[0] ?? el).focus();
        }
      }
    };
    const onFocus = (event: FocusEvent) => {
      if (isTop() && !el.contains(event.target as Node)) focus();
    };
    window.addEventListener('keydown', onKey, true);
    document.addEventListener('focusin', onFocus);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      document.removeEventListener('focusin', onFocus);
      if (previous?.isConnected && (el.contains(document.activeElement) || document.activeElement === document.body)) previous.focus({ preventScroll: true });
    };
  }, [ref]);
}
