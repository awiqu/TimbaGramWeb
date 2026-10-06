import type { MessageDTO } from '@timba/shared';
import { create } from 'zustand';

/** The message that just came in while the app is open: a card over the screen, like a push (components/IncomingPopup.tsx). */
export const useIncoming = create<{ msg: MessageDTO | null; seq: number }>(() => ({ msg: null, seq: 0 }));

export const showIncoming = (msg: MessageDTO) => useIncoming.setState((s) => ({ msg, seq: s.seq + 1 }));
export const hideIncoming = () => useIncoming.setState({ msg: null });
