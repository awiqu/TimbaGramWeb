import { useSyncExternalStore } from 'react';
import type { SidebarView } from '../store';

/** From this width the app is a computer layout: a rail on the left, settings and games on the whole screen. */
const QUERY = '(min-width: 768px)';

const subscribe = (cb: () => void) => {
  const m = window.matchMedia(QUERY);
  m.addEventListener('change', cb);
  return () => m.removeEventListener('change', cb);
};

export const useDesktop = () => useSyncExternalStore(subscribe, () => window.matchMedia(QUERY).matches, () => false);

/** The views that live in the chat-list column; every other one is a settings screen. */
export const LIST_VIEWS: SidebarView[] = ['chats', 'contacts', 'calls', 'newGroup', 'newChannel'];

/** Sub-screens and the screen they come back to */
export const PARENT_VIEW: Partial<Record<SidebarView, SidebarView>> = {
  bankTransfer: 'pupsobank',
  bankAi: 'pupsobank',
  bankHistory: 'pupsobank',
  bankNotifications: 'pupsobank',
  supportNotifications: 'support',
  supportNew: 'support',
  supportTicket: 'support',
  stickerPack: 'stickers',
  pvp: 'games',
  pvpMatch: 'pvp',
  bots: 'advanced',
  botNew: 'bots',
  bot: 'bots',
};

/** The row of the settings menu a screen belongs to */
export function sectionOf(view: SidebarView): SidebarView {
  let v = view;
  for (let p = PARENT_VIEW[v]; p; p = PARENT_VIEW[v]) v = p;
  return v;
}
