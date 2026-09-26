import type { Prefs } from '@timba/shared';
import { t } from '../strings';

export const ACCENTS = ['#3390ec', '#4fae4e', '#8e6cef', '#e35a9a', '#f5883a', '#e5534b', '#2fb4ad', '#5c6bc0'];

export const WALLPAPERS: { id: string; name: string; light: string; dark: string }[] = [
  {
    id: 'default',
    name: t.wallpapers.default!,
    light: 'radial-gradient(circle at 20% 20%, #d6e8c6 0, transparent 40%), radial-gradient(circle at 80% 30%, #c5e0d4 0, transparent 45%), radial-gradient(circle at 40% 85%, #e2e6b8 0, transparent 45%), #cfe0bd',
    dark: 'radial-gradient(circle at 20% 20%, #1d2a3a 0, transparent 45%), radial-gradient(circle at 80% 70%, #232640 0, transparent 45%), #0f1621',
  },
  { id: 'plain', name: t.wallpapers.plain!, light: '#e7ebf0', dark: '#0e1621' },
  {
    id: 'ocean',
    name: t.wallpapers.ocean!,
    light: 'linear-gradient(160deg, #a8d8ff 0%, #d0e8ff 50%, #b8f0e6 100%)',
    dark: 'linear-gradient(160deg, #0b2440 0%, #10213a 50%, #0b2e2c 100%)',
  },
  {
    id: 'sunset',
    name: t.wallpapers.sunset!,
    light: 'linear-gradient(160deg, #ffd6a5 0%, #ffc1cc 50%, #d7c4ff 100%)',
    dark: 'linear-gradient(160deg, #3a1f2b 0%, #2b1d3a 60%, #1b1e36 100%)',
  },
  {
    id: 'mint',
    name: t.wallpapers.mint!,
    light: 'linear-gradient(160deg, #d4fc79 0%, #96e6a1 100%)',
    dark: 'linear-gradient(160deg, #13301f 0%, #0f2a2a 100%)',
  },
  {
    id: 'lavender',
    name: t.wallpapers.lavender!,
    light: 'linear-gradient(160deg, #e0c3fc 0%, #8ec5fc 100%)',
    dark: 'linear-gradient(160deg, #2a1f44 0%, #152a44 100%)',
  },
];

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
  const theme = resolvedTheme(p);
  root.dataset.theme = theme;
  const accent = p.accent ?? ACCENTS[0]!;
  root.style.setProperty('--accent', accent);
  root.style.setProperty('--font-size', `${p.fontSize ?? 15}px`);
  const wp = WALLPAPERS.find((w) => w.id === (p.wallpaper ?? 'default')) ?? WALLPAPERS[0]!;
  root.style.setProperty('--wallpaper', theme === 'dark' ? wp.dark : wp.light);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#17212b' : accent);
}

media.addEventListener('change', () => applyPrefs(loadLocalPrefs()));
