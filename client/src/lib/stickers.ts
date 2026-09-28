import type { StickerDTO, StickerPackDTO, StickerPacksDTO } from '@timba/shared';
import { BUILTIN_STICKER_PREFIX, BUILTIN_STICKERS, EV } from '@timba/shared';
import type { Socket } from 'socket.io-client';
import { create } from 'zustand';
import { useStore } from '../store';
import { get } from './api';

/** The sticker panel: the built-in pack plus the packs the user made or added. */
interface StickersState {
  /** whose packs these are: switching accounts loads them again */
  userId: number | null;
  packs: StickerPackDTO[] | null;
  ownCount: number;
  recent: StickerDTO[];
  /** a pack shown in a window (from a message, a link or the settings) */
  viewing: PackSource | null;
  /** the own pack open in Настройки → Стикеры */
  editingId: number | null;
}

export type PackSource = { kind: 'builtin' } | { kind: 'id'; id: number } | { kind: 'token'; token: string };

export const useStickers = create<StickersState>(() => ({
  userId: null,
  packs: null,
  ownCount: 0,
  recent: [],
  viewing: null,
  editingId: null,
}));

/** The built-in ТимбаГрам pack as stickers. */
export const BUILTIN_PACK: StickerDTO[] = BUILTIN_STICKERS.map((s) => ({
  id: `${BUILTIN_STICKER_PREFIX}${s.key}`,
  fileId: null,
  emoji: s.emoji,
  packId: null,
}));

const RECENT_MAX = 20;
const recentKey = (userId: number) => `tg_recent_stickers_${userId}`;

function readRecent(userId: number): StickerDTO[] {
  try {
    const list = JSON.parse(localStorage.getItem(recentKey(userId)) ?? '[]') as StickerDTO[];
    return Array.isArray(list) ? list.filter((s) => s && typeof s.id === 'string').slice(0, RECENT_MAX) : [];
  } catch {
    return [];
  }
}

let loading: Promise<void> | null = null;

export function loadStickers(force = false): Promise<void> {
  const me = useStore.getState().me;
  if (!me) return Promise.resolve();
  const st = useStickers.getState();
  if (!force && st.userId === me.id && st.packs) return Promise.resolve();
  if (loading && !force) return loading;
  if (st.userId !== me.id) useStickers.setState({ userId: me.id, packs: null, ownCount: 0, recent: readRecent(me.id), editingId: null });
  loading = get<StickerPacksDTO>('/api/stickers')
    .then((r) => {
      if (useStore.getState().me?.id !== me.id) return;
      // "recent" follows edits of the packs; stickers taken out of them disappear from it
      const alive = new Map([...BUILTIN_PACK, ...r.packs.flatMap((p) => p.stickers)].map((s) => [s.id, s]));
      const recent = useStickers.getState().recent.flatMap((s) => alive.get(s.id) ?? []);
      useStickers.setState({ packs: r.packs, ownCount: r.ownCount, recent });
    })
    .finally(() => {
      loading = null;
    });
  return loading;
}

/** Put a pack the server returned into the panel (created, renamed, edited, added). */
export function upsertPack(pack: StickerPackDTO) {
  const packs = useStickers.getState().packs ?? [];
  const has = packs.some((p) => p.id === pack.id);
  const next = has ? packs.map((p) => (p.id === pack.id ? pack : p)) : pack.added ? [...packs, pack] : packs;
  useStickers.setState({ packs: next, ownCount: next.filter((p) => p.mine).length });
}

export function dropPack(id: number) {
  const packs = (useStickers.getState().packs ?? []).filter((p) => p.id !== id);
  useStickers.setState({
    packs,
    ownCount: packs.filter((p) => p.mine).length,
    recent: useStickers.getState().recent.filter((s) => s.packId !== id),
  });
}

export function rememberSticker(s: StickerDTO) {
  const me = useStore.getState().me;
  if (!me) return;
  const recent = [s, ...useStickers.getState().recent.filter((x) => x.id !== s.id)].slice(0, RECENT_MAX);
  useStickers.setState({ recent });
  try {
    localStorage.setItem(recentKey(me.id), JSON.stringify(recent));
  } catch {
    /* private mode */
  }
}

export const stickerLink = (token: string) => `${location.origin}/addstickers/${token}`;

/** Another tab (or the pack's author) changed the packs: load them again when they were loaded. */
export function bindStickerEvents(s: Socket) {
  s.on(EV.stickersUpdate, () => {
    if (useStickers.getState().packs) void loadStickers(true).catch(() => {});
  });
}
