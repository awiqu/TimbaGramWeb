import type { GiftAdminCommand, GiftAdminInventoryCommand, GiftCatalogItem, GiftCommand, GiftEntryDTO, GiftKind, GiftOwner, GiftReceipt, GiftShowcaseDTO } from '@timba/shared';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { ApiError, get, post } from './api';
import { createRequestId } from './requestId';

export type GiftInput = GiftCommand extends infer C ? C extends GiftCommand ? Omit<C, 'requestId'> : never : never;
export type GiftAdminInput = GiftAdminCommand extends infer C ? C extends GiftAdminCommand ? Omit<C, 'requestId'> : never : never;
export type GiftAdminInventoryInput = GiftAdminInventoryCommand extends infer C ? C extends GiftAdminInventoryCommand ? Omit<C, 'requestId'> : never : never;
export type GiftScreen = { tab: 'catalog' | 'market' | 'showcase'; owner?: GiftOwner }
  | { tab: 'myGifts'; owner: GiftOwner }
  | { tab: 'inventory'; id: string; fallback?: import('@timba/shared').GiftMessageDTO; sentAt?: number };

export function giftKind(item: GiftCatalogItem): GiftKind {
  return item.supply === null ? 'ordinary' : 'limited';
}

let revision = 0;
const updates = new Set<() => void>();
const subscribe = (listener: () => void) => {
  updates.add(listener);
  return () => { updates.delete(listener); };
};
export function refreshGifts() {
  revision++;
  for (const listener of updates) listener();
}

let screen: GiftScreen | null = null;
const screens = new Set<() => void>();
const subscribeScreen = (listener: () => void) => {
  screens.add(listener);
  return () => { screens.delete(listener); };
};
export const useGiftScreen = () => useSyncExternalStore(subscribeScreen, () => screen);
export function openGifts(next: GiftScreen | null) {
  screen = next;
  for (const listener of screens) listener();
}

export function useGiftResource<T>(path: string | null, viewer?: number | null) {
  const rev = useSyncExternalStore(subscribe, () => revision);
  const [state, setState] = useState<{ path: string; viewer: typeof viewer; data?: T; error?: Error }>();
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!path) return;
    let obsolete = false;
    get<T>(path).then(
      data => { if (!obsolete) setState({ path, viewer, data }); },
      error => { if (!obsolete) setState({ path, viewer, error }); },
    );
    return () => { obsolete = true; };
  }, [path, rev, retry, viewer]);
  const current = state?.path === path && state.viewer === viewer ? state : undefined;
  return { data: current?.data, error: current?.error, reload: () => setRetry(n => n + 1) };
}

export const useGiftCatalog = (viewer?: number) =>
  useGiftResource<{ enabled: boolean; items: GiftCatalogItem[] }>(viewer ? '/api/gifts' : null, viewer);

export function useGiftEntry(owner: GiftOwner | undefined, viewer?: number) {
  return useGiftResource<GiftEntryDTO>(
    owner && viewer ? `/api/gifts/entry/${owner.type}/${owner.id}` : null, viewer,
  );
}

export function useGiftShowcase(owner: GiftOwner | undefined, viewer?: number, query = '') {
  return useGiftResource<GiftShowcaseDTO>(
    owner && viewer ? `/api/gifts/showcase/${owner.type}/${owner.id}${query}` : null, viewer,
  );
}

const pending = new Map<string, string>();
async function receipt(viewer: number, path: string, payload: GiftInput | GiftAdminInput | GiftAdminInventoryInput | { data: string }) {
  const serialized = JSON.stringify([viewer, path, payload]);
  const digest = await crypto.subtle?.digest('SHA-256', new TextEncoder().encode(serialized));
  const key = digest ? 'tg:gifts:' + Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('') : serialized;
  let saved: string | null = null;
  try { if (digest) saved = sessionStorage.getItem(key); } catch { /* storage unavailable */ }
  const requestId = saved ?? pending.get(key) ?? createRequestId();
  pending.set(key, requestId);
  try { if (digest) sessionStorage.setItem(key, requestId); } catch { /* keep request in memory */ }
  const clear = () => {
    pending.delete(key);
    try { if (digest) sessionStorage.removeItem(key); } catch { /* storage unavailable */ }
  };
  try {
    const result = await post<GiftReceipt>(path, { ...payload, requestId });
    clear();
    refreshGifts();
    return result;
  } catch (error) {
    if (error instanceof ApiError && error.status >= 400 && error.status < 500 && error.status !== 429) clear();
    throw error;
  }
}

export const sendGiftCommand = (viewer: number, payload: GiftInput) => receipt(viewer, '/api/gifts/operations', payload);
export const sendGiftAdminCommand = (viewer: number, payload: GiftAdminInput) => receipt(viewer, '/api/gifts/admin', payload);
export const sendGiftAdminInventoryCommand = (viewer: number, userId: number, payload: GiftAdminInventoryInput) =>
  receipt(viewer, `/api/admin/users/${userId}/gifts`, payload);
export const uploadGiftArt = (viewer: number, data: string) => receipt(viewer, '/api/gifts/admin/art', { data });
