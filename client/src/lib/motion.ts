import { useEffect, useRef, useState } from 'react';

/** A drag that goes past its limit gets harder and harder, like a rubber band: `over` is how far past, the result never reaches `limit`. */
export const rubber = (over: number, limit: number) => limit * (1 - Math.exp(-over / limit));

/** A short tick under the finger (where the phone can do it). */
export const tick = (ms = 8) => navigator.vibrate?.(ms);

/**
 * Keeps the last value for `ms` after it becomes null, so that what shows it can close with an animation:
 * returns the value to draw and whether it is on its way out.
 */
export function useLingering<T>(value: T | null, ms: number): [T | null, boolean] {
  const [shown, setShown] = useState<T | null>(value);
  const [leaving, setLeaving] = useState(false);
  const last = useRef<T | null>(value);
  useEffect(() => {
    if (value) {
      last.current = value;
      setShown((prev) => (prev === value ? prev : value));
      setLeaving(false);
      return;
    }
    if (!last.current) return;
    setLeaving(true);
    const id = setTimeout(() => {
      last.current = null;
      setShown(null);
      setLeaving(false);
    }, ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  // while the value is there the bar is drawn from it at once; the state catches up one render later
  return [value ?? shown, !value && leaving];
}
