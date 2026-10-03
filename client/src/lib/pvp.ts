import type { PvpMatchDTO } from '@timba/shared';
import { EV } from '@timba/shared';
import type { Socket } from 'socket.io-client';
import { create } from 'zustand';
import { loadBank, ui, useStore } from '../store';
import { get } from './api';

/**
 * Multiplayer games on ТК (the duel and the dice): the player's matches, kept up to date by the
 * server's `pvp:update` events, and the invite that pops up while the app is open.
 */
interface PvpState {
  matches: Record<number, PvpMatchDTO>;
  loaded: boolean;
  /** the match open on the game screen */
  openId: number | null;
  /** an invite that just came in: a card over the app */
  invite: PvpMatchDTO | null;
}

export const usePvp = create<PvpState>(() => ({ matches: {}, loaded: false, openId: null, invite: null }));

export const isOver = (m: PvpMatchDTO) => m.status !== 'pending' && m.status !== 'active';

export function upsertMatch(m: PvpMatchDTO) {
  usePvp.setState((s) => ({
    matches: { ...s.matches, [m.id]: m },
    // an invite that is no longer pending leaves the screen
    invite: s.invite?.id === m.id && m.status !== 'pending' ? null : s.invite,
  }));
}

export async function loadPvp() {
  const list = await get<PvpMatchDTO[]>('/api/pvp');
  const matches: Record<number, PvpMatchDTO> = {};
  for (const m of list) matches[m.id] = m;
  // replaced, not merged: after switching accounts the old account's matches must not stay
  usePvp.setState({ matches, loaded: true });
}

/** Does this match wait for me: an invite to answer, or my move in a started game */
export const waitsForMe = (m: PvpMatchDTO, me: number) =>
  (m.status === 'pending' && m.opponent.id === me) ||
  (m.status === 'active' && (m.game === 'duel' ? m.turn === me : m.rolls[me] === undefined));

/** The red number: invites and moves that wait for the player. */
export function usePvpWaiting(): number {
  const me = useStore((s) => s.me?.id ?? 0);
  return usePvp((s) => Object.values(s.matches).filter((m) => waitsForMe(m, me)).length);
}

export function openMatch(id: number) {
  usePvp.setState({ openId: id, invite: null });
  ui.setSidebar('pvpMatch');
}

export function bindPvpEvents(s: Socket) {
  // the badge must be right without opening the games, and after a gap in the connection
  s.on('connect', () => void loadPvp().catch(() => {}));
  s.on(EV.pvp, (m: PvpMatchDTO) => {
    const prev = usePvp.getState().matches[m.id];
    upsertMatch(m);
    // coins move when a game starts and when it ends
    if (!prev || prev.status !== m.status) void loadBank();
    const meId = useStore.getState().me?.id;
    const st = usePvp.getState();
    const watching = useStore.getState().sidebar === 'pvpMatch' && st.openId === m.id;
    if (!prev && m.status === 'pending' && m.opponent.id === meId && !watching) usePvp.setState({ invite: m });
  });
}
