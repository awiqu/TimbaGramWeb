import { Big } from './bignum.js';
import { scoreGame } from './leaderboard.js';

/**
 * Progress of the mini-games (records, the clicker, the level of Helix Jump) is kept on the server
 * per account, so it survives a cleared browser, a second device and an evicted localStorage.
 * Client and server share the rule of which of two saves is better: progress never goes backwards.
 */

export const GAME_SAVE_KEY_RE = /^[A-Za-z0-9][A-Za-z0-9:_.-]{0,39}$/;
/** keys per account */
export const GAME_SAVES_MAX = 60;
/** one value, JSON */
export const GAME_SAVE_MAX_BYTES = 8192;

/** `best:minesweeper` → a record where fewer is better */
function lowerIsBetter(key: string): boolean {
  const m = /^best:(.+)$/.exec(key);
  if (!m) return false;
  return !!scoreGame(m[1] === '2048' ? 'g2048' : m[1]!)?.lower;
}

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const field = (v: unknown, name: string): unknown => (v && typeof v === 'object' ? (v as Record<string, unknown>)[name] : undefined);

/** Should `next` replace `old`? A save that is not worse wins; unknown shapes are last-write-wins. */
export function betterSave(key: string, old: unknown, next: unknown): boolean {
  if (old === undefined || old === null) return true;
  if (num(old) && num(next)) {
    if (!lowerIsBetter(key)) return next > old;
    // 0 means "no record yet"
    return next > 0 && (old <= 0 || next < old);
  }
  if (key === 'clicker') {
    // a deliberate reset starts a new epoch, which beats any progress of the old one
    const [ea, eb] = [Number(field(old, 'epoch') ?? 0), Number(field(next, 'epoch') ?? 0)];
    if (ea !== eb) return eb > ea;
    // a rebirth (more of them made) beats a save from before it, even if that one earned more in total
    const [ra, rb] = [Number(field(old, 'resets') ?? 0), Number(field(next, 'resets') ?? 0)];
    if (ra !== rb) return rb > ra;
    // the one that earned more all-time wins; a save without the total falls back to the time of saving
    // totals can be beyond a double: they are saved as a number or as a pair [mantissa, exponent]
    const dec = (v: unknown) => (v === undefined || v === null ? null : Big.decode(v));
    const [a, b] = [dec(field(old, 'total')), dec(field(next, 'total'))];
    // equal totals (nothing was earned between two saves, e.g. only upgrades were bought) go to the later save,
    // otherwise the purchase would be thrown away by the older copy
    if (a && b) return b.cmp(a) !== 0 ? b.gt(a) : Number(field(next, 'savedAt') ?? 0) >= Number(field(old, 'savedAt') ?? 0);
    if (b && !a) return true;
    if (a && !b) return false;
    return Number(field(next, 'savedAt') ?? 0) >= Number(field(old, 'savedAt') ?? 0);
  }
  return true;
}
