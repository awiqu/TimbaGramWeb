import type { Prefs } from '@timba/shared';
import { t } from '../strings';

export interface ColorTheme {
  id: string;
  name: string;
  accent: string;
  /** chat background in the light and dark modes */
  light: string;
  dark: string;
}

const PATTERN_LIGHT =
  'radial-gradient(circle at 20% 20%, #d6e8c6 0, transparent 40%), radial-gradient(circle at 80% 30%, #c5e0d4 0, transparent 45%), radial-gradient(circle at 40% 85%, #e2e6b8 0, transparent 45%), #cfe0bd';
const PATTERN_DARK = 'radial-gradient(circle at 20% 20%, #1b2230 0, transparent 45%), radial-gradient(circle at 80% 70%, #221d30 0, transparent 45%), #0b0b0e';
const OCEAN = ['linear-gradient(160deg, #a8d8ff 0%, #d0e8ff 50%, #b8f0e6 100%)', 'linear-gradient(160deg, #0b2440 0%, #10213a 50%, #0b2e2c 100%)'] as const;
const SUNSET = ['linear-gradient(160deg, #ffd6a5 0%, #ffc1cc 50%, #d7c4ff 100%)', 'linear-gradient(160deg, #3a1f2b 0%, #2b1d3a 60%, #1b1e36 100%)'] as const;

const theme = (id: string, accent: string, light: string, dark: string): ColorTheme => ({ id, name: t.themes[id] ?? id, accent, light, dark });

/** Ready-made themes: an accent color with a matching chat background (Профиль → Оформление). The first one is the default. */
export const COLOR_THEMES: ColorTheme[] = [
  theme('slate', '#3398ed',
    'radial-gradient(ellipse at 96% 5%, #b8dafa, transparent 60%), radial-gradient(ellipse at 10% 96%, #c1e8dc, transparent 62%), #e2e8fc',
    'radial-gradient(ellipse at 96% 5%, #1c3e60, transparent 62%), radial-gradient(ellipse at 10% 96%, #123a40, transparent 60%), #10192b'),
  theme('aurora', '#18c29c', 'linear-gradient(135deg, #b9f6e0 0%, #b5dcff 50%, #e1c9ff 100%)', 'linear-gradient(135deg, #062a26 0%, #0b1f3a 50%, #221338 100%)'),
  theme('classic', '#3390ec', PATTERN_LIGHT, PATTERN_DARK),
  theme('simple', '#2f6bf0', '#e7ebf0', '#0b0b0d'),
  theme('midnight', '#5b7cfa', 'linear-gradient(160deg, #c9d3f5 0%, #b3c0ee 55%, #d1d9f7 100%)', 'linear-gradient(160deg, #070b1f 0%, #0d1433 55%, #080c22 100%)'),
  theme('ocean', '#2fb4ad', ...OCEAN),
  theme('sunset', '#e5534b', ...SUNSET),
  theme('emerald', '#10a36b', 'linear-gradient(160deg, #c3f1dc 0%, #a3e4c6 55%, #d0f5e4 100%)', 'linear-gradient(160deg, #05241a 0%, #0a3024 55%, #051c14 100%)'),
  theme('grape', '#6a4cc3', 'linear-gradient(160deg, #d9ccf7 0%, #c3b1f0 55%, #ddd3f8 100%)', 'linear-gradient(160deg, #150f2b 0%, #1e1540 55%, #110c22 100%)'),
  theme('graphite', '#6b7785', 'linear-gradient(160deg, #e3e6ea 0%, #cfd4da 100%)', 'linear-gradient(160deg, #16181b 0%, #1d2024 100%)'),
  theme('cherry', '#c2185b', 'linear-gradient(160deg, #ffd1dc 0%, #f8b3c8 50%, #f3c6d9 100%)', 'linear-gradient(160deg, #2e0f1c 0%, #3a1224 60%, #1e0c16 100%)'),
];

/** Themes that were taken out of the list: whoever had one gets the closest of the remaining. */
const RETIRED: Record<string, string> = {
  rose: 'cherry', mint: 'emerald', violet: 'grape', amber: 'sunset', sky: 'ocean', forest: 'emerald', peach: 'sunset',
  lemon: 'sunset', coffee: 'sunset', lagoon: 'ocean', berry: 'grape', neon: 'cherry', sakura: 'cherry', arctic: 'ocean',
  desert: 'sunset', space: 'midnight', candy: 'cherry', ruby: 'cherry',
};

/** Chat backgrounds of the old manual picker, with the themes built on each of them. */
const LEGACY_WALLPAPERS: Record<string, string[]> = {
  default: ['classic'],
  plain: ['simple', 'graphite'],
  ocean: ['ocean'],
  sunset: ['sunset'],
  mint: ['emerald'],
  lavender: ['grape', 'cherry'],
};

function rgb(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function distance(a: string, b: string) {
  const x = rgb(a);
  const y = rgb(b);
  if (!x || !y) return Infinity;
  return (x[0] - y[0]) ** 2 + (x[1] - y[1]) ** 2 + (x[2] - y[2]) ** 2;
}

/**
 * The theme in use. Before themes were the only choice people could pick an accent color and a chat
 * background separately; such settings map to the closest theme: one built on the same background,
 * with the nearest accent color.
 */
export function currentTheme(p: Prefs): ColorTheme {
  const id = p.colorTheme && (RETIRED[p.colorTheme] ?? p.colorTheme);
  const byId = COLOR_THEMES.find((th) => th.id === id);
  if (byId) return byId;
  if (!p.accent && !p.wallpaper) return COLOR_THEMES[0]!;
  const ids = (p.wallpaper && LEGACY_WALLPAPERS[p.wallpaper]) || null;
  const pool = ids ? COLOR_THEMES.filter((th) => ids.includes(th.id)) : COLOR_THEMES;
  if (!p.accent) return pool[0]!;
  return pool.reduce((best, th) => (distance(th.accent, p.accent!) < distance(best.accent, p.accent!) ? th : best));
}

const KEY = 'tg_prefs';

export function loadLocalPrefs(): Prefs {
  try {
    return JSON.parse(localStorage.getItem(KEY) || '{}');
  } catch {
    return {};
  }
}

export function saveLocalPrefs(p: Prefs) {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* ignore */
  }
}

const media = window.matchMedia('(prefers-color-scheme: dark)');

export function resolvedTheme(p: Prefs): 'light' | 'dark' {
  const theme = p.theme ?? 'dark';
  return theme === 'system' ? (media.matches ? 'dark' : 'light') : theme;
}

type GlassMode = 'auto' | 'glass' | 'solid';
const GLASS_KEY = 'tg_glass_mode';
export function readGlassMode(): GlassMode {
  const active = document.documentElement.dataset.glass;
  if (active === 'auto' || active === 'glass' || active === 'solid') return active;
  try {
    const saved = localStorage.getItem(GLASS_KEY);
    if (saved === 'glass' || saved === 'solid') return saved;
  } catch { /* Storage is optional in private WebViews. */ }
  return 'auto';
}

export function setGlassMode(mode: GlassMode) {
  document.documentElement.dataset.glass = mode;
  try { localStorage.setItem(GLASS_KEY, mode); } catch { /* Keep this session's choice. */ }
}

export function applyPrefs(p: Prefs) {
  document.documentElement.dataset.glass = readGlassMode();
  const root = document.documentElement;
  const mode = resolvedTheme(p);
  root.dataset.theme = mode;
  root.dataset.colorfulIcons = p.colorfulIcons ? 'true' : 'false';
  const th = currentTheme(p);
  root.dataset.colorTheme = th.id;
  root.style.setProperty('--accent', `var(--phone-accent, ${th.accent})`);
  root.style.setProperty('--font-size', `${p.fontSize ?? 15}px`);
  root.style.setProperty('--wallpaper', `var(--phone-wallpaper, ${mode === 'dark' ? th.dark : th.light})`);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', getComputedStyle(root).getPropertyValue('--bg-2').trim());
}

media.addEventListener('change', () => applyPrefs(loadLocalPrefs()));
