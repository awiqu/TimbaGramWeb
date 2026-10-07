import { type ComponentType, type LazyExoticComponent, lazy } from 'react';

/** A named export of a module that is loaded when it is first drawn (the rest of the app does not wait for it). */
export function lazyNamed<M, K extends keyof M>(load: () => Promise<M>, name: K): LazyExoticComponent<Extract<M[K], ComponentType<any>>> {
  return lazy(() => load().then((m) => ({ default: m[name] as Extract<M[K], ComponentType<any>> })));
}

/**
 * A new version of the app was published while this tab was open: the files of the old one are gone from the server.
 * The first time that happens the page reloads to pick up the new files; if it keeps happening, it is left alone.
 */
export function reloadOnStaleChunk() {
  window.addEventListener('vite:preloadError', (e) => {
    try {
      const last = Number(sessionStorage.getItem('tg.chunkReload') ?? 0);
      if (Date.now() - last < 30_000) return;
      sessionStorage.setItem('tg.chunkReload', String(Date.now()));
    } catch {
      return;
    }
    e.preventDefault();
    window.location.reload();
  });
}

/** Loads a part of the app that is likely to be needed soon, once the browser has nothing better to do. */
export function prefetchWhenIdle(...loaders: (() => Promise<unknown>)[]) {
  // not on a metered connection
  if ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return;
  const run = () => loaders.forEach((l) => void l().catch(() => {}));
  if ('requestIdleCallback' in window) window.requestIdleCallback(run, { timeout: 8000 });
  else setTimeout(run, 4000);
}
