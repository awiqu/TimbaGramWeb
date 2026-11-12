import type { CoinReactionsDTO } from '@timba/shared';
import { ApiError, post } from './api';

export interface CoinReactionRequest { amount: number; requestId: string }
const pending = new Map<string, CoinReactionRequest>();
const key = (userId: number, messageId: number) => `tg:coin-reaction:${userId}:${messageId}`;

/** Keep an uncertain payment's id across retries and reloads: never charge twice. */
export function pendingCoinReaction(userId: number, messageId: number): CoinReactionRequest | undefined {
  const storageKey = key(userId, messageId);
  if (pending.has(storageKey)) return pending.get(storageKey);
  try {
    const value = JSON.parse(sessionStorage.getItem(storageKey) ?? 'null') as CoinReactionRequest | null;
    if (value && Number.isInteger(value.amount) && value.amount > 0 && typeof value.requestId === 'string') {
      pending.set(storageKey, value);
      return value;
    }
  } catch { /* unavailable storage */ }
}

export async function sendCoinReaction(userId: number, messageId: number, amount: number) {
  const storageKey = key(userId, messageId);
  const request = pendingCoinReaction(userId, messageId) ?? { amount, requestId: crypto.randomUUID() };
  pending.set(storageKey, request);
  try { sessionStorage.setItem(storageKey, JSON.stringify(request)); } catch { /* private mode */ }
  const clear = () => {
    pending.delete(storageKey);
    try { sessionStorage.removeItem(storageKey); } catch { /* private mode */ }
  };
  try {
    const result = await post<CoinReactionsDTO>(`/api/messages/${messageId}/coin-reactions`, request);
    clear();
    return result;
  } catch (error) {
    // A lost response may already have committed. Retry that exact request only.
    if (error instanceof ApiError && error.status > 0 && error.status < 500) clear();
    throw error;
  }
}
