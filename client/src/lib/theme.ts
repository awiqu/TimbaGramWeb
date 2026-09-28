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
const MINT = ['linear-gradient(160deg, #d4fc79 0%, #96e6a1 100%)', 'linear-gradient(160deg, #13301f 0%, #0f2a2a 100%)'] as const;
const LAVENDER = ['linear-gradient(160deg, #e0c3fc 0%, #8ec5fc 100%)', 'linear-gradient(160deg, #2a1f44 0%, #152a44 100%)'] as const;

const theme = (id: string, accent: string, light: string, dark: string): ColorTheme => ({ id, name: t.themes[id] ?? id, accent, light, dark });

/** Ready-made themes: an accent color with a matching chat background (Настройки → Оформление). */
export const COLOR_THEMES: ColorTheme[] = [
  theme('classic', '#3390ec', PATTERN_LIGHT, PATTERN_DARK),
  theme('simple', '#2f6bf0', '#e7ebf0', '#0b0b0d'),
  theme('ocean', '#2fb4ad', ...OCEAN),
  theme('sunset', '#e5534b', ...SUNSET),
  theme('rose', '#e35a9a', ...LAVENDER),
  theme('mint', '#4fae4e', ...MINT),
  theme('violet', '#8e6cef', ...LAVENDER),
  theme('amber', '#f5883a', ...SUNSET),
  theme('sky', '#1e9bf0', 'linear-gradient(180deg, #cfe9ff 0%, #eaf5ff 60%, #ffffff 100%)', 'linear-gradient(180deg, #0c1d33 0%, #0d1622 100%)'),
  theme('forest', '#2e8b57', 'linear-gradient(160deg, #cfe6c8 0%, #a9d3a0 55%, #8fc49a 100%)', 'linear-gradient(160deg, #0e1f14 0%, #132a1c 55%, #0b1a14 100%)'),
  theme('cherry', '#c2185b', 'linear-gradient(160deg, #ffd1dc 0%, #f8b3c8 50%, #f3c6d9 100%)', 'linear-gradient(160deg, #2e0f1c 0%, #3a1224 60%, #1e0c16 100%)'),
  theme('peach', '#ff7a59', 'linear-gradient(160deg, #ffe0d1 0%, #ffcbb3 55%, #ffd9c2 100%)', 'linear-gradient(160deg, #2f1a14 0%, #3a1f18 60%, #20140f 100%)'),
  theme('lemon', '#d4a20b', 'linear-gradient(160deg, #fff6c2 0%, #fde98a 55%, #fff1b0 100%)', 'linear-gradient(160deg, #262110 0%, #2e2811 60%, #1a170b 100%)'),
  theme('graphite', '#6b7785', 'linear-gradient(160deg, #e3e6ea 0%, #cfd4da 100%)', 'linear-gradient(160deg, #16181b 0%, #1d2024 100%)'),
  theme('midnight', '#5b7cfa', 'linear-gradient(160deg, #c9d3f5 0%, #b3c0ee 55%, #d1d9f7 100%)', 'linear-gradient(160deg, #070b1f 0%, #0d1433 55%, #080c22 100%)'),
  theme('aurora', '#18c29c', 'linear-gradient(135deg, #b9f6e0 0%, #b5dcff 50%, #e1c9ff 100%)', 'linear-gradient(135deg, #062a26 0%, #0b1f3a 50%, #221338 100%)'),
  theme('coffee', '#a0643c', 'linear-gradient(160deg, #eadbc8 0%, #dcc3a6 55%, #e8d7c1 100%)', 'linear-gradient(160deg, #1e1510 0%, #2a1c14 60%, #17100c 100%)'),
  theme('lagoon', '#0aa3c2', 'linear-gradient(160deg, #b2f0ef 0%, #9fe0f0 50%, #c9f5e9 100%)', 'linear-gradient(160deg, #06262b 0%, #0a2f38 55%, #06201f 100%)'),
  theme('berry', '#9c27b0', 'linear-gradient(160deg, #f1c6f5 0%, #d9b7f7 55%, #f5cde6 100%)', 'linear-gradient(160deg, #240d2c 0%, #2c1238 60%, #1a0b22 100%)'),
  theme('neon', '#ff2d95', 'linear-gradient(135deg, #ffd1f0 0%, #d8d0ff 50%, #c7f5ff 100%)', 'linear-gradient(135deg, #1a0526 0%, #0b0b2a 50%, #002a33 100%)'),
  theme('sakura', '#f06292', 'radial-gradient(circle at 25% 25%, #ffe1ec 0, transparent 45%), radial-gradient(circle at 75% 70%, #ffd0e0 0, transparent 45%), #fff0f5', 'radial-gradient(circle at 25% 25%, #3a1a28 0, transparent 45%), radial-gradient(circle at 75% 70%, #2e1422 0, transparent 45%), #150b10'),
  theme('arctic', '#4aa3df', 'linear-gradient(180deg, #f2f8fc 0%, #dcebf5 100%)', 'linear-gradient(180deg, #0f171e 0%, #142230 100%)'),
  theme('desert', '#d98a3a', 'linear-gradient(160deg, #f7e2c0 0%, #efc998 55%, #f5dcb5 100%)', 'linear-gradient(160deg, #2a1c0e 0%, #33220f 60%, #1d140a 100%)'),
  theme('grape', '#6a4cc3', 'linear-gradient(160deg, #d9ccf7 0%, #c3b1f0 55%, #ddd3f8 100%)', 'linear-gradient(160deg, #150f2b 0%, #1e1540 55%, #110c22 100%)'),
  theme('emerald', '#10a36b', 'linear-gradient(160deg, #c3f1dc 0%, #a3e4c6 55%, #d0f5e4 100%)', 'linear-gradient(160deg, #05241a 0%, #0a3024 55%, #051c14 100%)'),
  theme('space', '#7c4dff', 'radial-gradient(circle at 30% 20%, #e1d8ff 0, transparent 45%), radial-gradient(circle at 70% 80%, #cfe0ff 0, transparent 45%), #e9e6f7', 'radial-gradient(circle at 30% 20%, #241a4a 0, transparent 40%), radial-gradient(circle at 70% 80%, #0f2447 0, transparent 40%), #05050d'),
  theme('candy', '#ff5fa2', 'linear-gradient(135deg, #ffd6e8 0%, #fff3b0 50%, #c8f7ff 100%)', 'linear-gradient(135deg, #2b1020 0%, #2a2610 50%, #0c2830 100%)'),
  theme('ruby', '#d32f2f', 'linear-gradient(160deg, #f8cfcf 0%, #f2b6b6 55%, #f9d8d8 100%)', 'linear-gradient(160deg, #260a0a 0%, #330d0d 55%, #1c0808 100%)'),
];

/** Chat backgrounds of the old manual picker, with the themes built on each of them. */
const LEGACY_WALLPAPERS: Record<string, string[]> = {
  default: ['classic'],
  plain: ['simple', 'graphite', 'arctic'],
  ocean: ['ocean', 'lagoon', 'sky'],
  sunset: ['sunset', 'amber', 'peach', 'desert'],
  mint: ['mint', 'forest', 'emerald'],
  lavender: ['rose', 'violet', 'grape', 'berry'],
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
  const byId = COLOR_THEMES.find((th) => th.id === p.colorTheme);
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
  const theme = p.theme ?? 'system';
  return theme === 'system' ? (media.matches ? 'dark' : 'light') : theme;
}

export function applyPrefs(p: Prefs) {
  const root = document.documentElement;
  const mode = resolvedTheme(p);
  root.dataset.theme = mode;
  const th = currentTheme(p);
  root.style.setProperty('--accent', th.accent);
  root.style.setProperty('--font-size', `${p.fontSize ?? 15}px`);
  root.style.setProperty('--wallpaper', mode === 'dark' ? th.dark : th.light);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', mode === 'dark' ? '#1c1c1d' : '#ffffff');
}

media.addEventListener('change', () => applyPrefs(loadLocalPrefs()));
