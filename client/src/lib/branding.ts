import type { AppStatus } from '@timba/shared';
import { APP_NAME } from '@timba/shared';
import { t } from '../strings';
import { loadLocalPrefs, resolvedTheme } from './theme';

/**
 * The name and logo set in the admin panel. Texts in strings.ts say "TimbaGram"; here that word
 * is replaced by the current name everywhere, and the favicon follows the uploaded logo.
 */
const originals = new Map<Record<string, unknown>, Record<string, string>>();
let currentName = APP_NAME;

function rename(obj: Record<string, unknown>, name: string) {
  let saved = originals.get(obj);
  if (!saved) {
    saved = {};
    originals.set(obj, saved);
  }
  for (const [k, v] of Object.entries(obj)) {
    if (typeof v === 'string' && (v.includes(APP_NAME) || k in saved)) {
      saved[k] ??= v;
      obj[k] = saved[k]!.split(APP_NAME).join(name);
    } else if (v && typeof v === 'object' && !Array.isArray(v)) {
      rename(v as Record<string, unknown>, name);
    }
  }
}

/** The logo for icons and the favicon: the dark one looks right on any background. */
export const logoUrl = (status: AppStatus | null | undefined) => `/api/logo?v=${status?.logoVersion ?? 0}`;

/** The built-in silver/graphite logo is shared by both themes; keep the theme URL for compatibility. */
export const themedLogoUrl = (status: AppStatus | null | undefined) =>
  `${logoUrl(status)}${resolvedTheme(loadLocalPrefs()) === 'light' ? '&theme=light' : ''}`;

export function applyBranding(status: AppStatus | null) {
  const name = status?.appName || APP_NAME;
  if (name !== currentName) {
    rename(t as unknown as Record<string, unknown>, name);
    if (document.title === currentName) document.title = name;
    currentName = name;
  }
  const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  const href = logoUrl(status);
  if (icon && !icon.href.endsWith(href)) {
    icon.href = href;
    icon.type = status?.logoVersion ? 'image/png' : 'image/svg+xml';
  }
}
