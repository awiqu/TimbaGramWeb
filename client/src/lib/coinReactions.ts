import { createRequestId } from './requestId';
import type { CoinReactionSummary, CoinReactionsDTO } from '@timba/shared';
import { coinReactionSchema } from '@timba/shared';
import { ApiError, post } from './api';

export interface CoinReactionRequest { amount: number; requestId: string }
const pending = new Map<string, CoinReactionRequest>();
const inFlight = new Map<string, Promise<CoinReactionsDTO>>();
const key = (userId: number, messageId: number) => `tg:coin-reaction:${userId}:${messageId}`;

export function mergeCoinReactionSummary(previous: CoinReactionSummary | undefined, update: CoinReactionSummary): CoinReactionSummary {
  return {
    total: Math.max(update.total, previous?.total ?? 0),
    contributors: Math.max(update.contributors, previous?.contributors ?? 0),
    mine: update.mine === undefined ? previous?.mine : Math.max(update.mine, previous?.mine ?? 0),
    canSend: update.canSend ?? previous?.canSend,
  };
}

/** Keep an uncertain payment's id across retries and reloads: never charge twice. */
export function pendingCoinReaction(userId: number, messageId: number): CoinReactionRequest | undefined {
  const storageKey = key(userId, messageId);
  if (pending.has(storageKey)) return pending.get(storageKey);
  try {
    const saved = sessionStorage.getItem(storageKey);
    if (!saved) return undefined;
    const value = coinReactionSchema.safeParse(JSON.parse(saved));
    if (value.success) {
      pending.set(storageKey, value.data);
      return value.data;
    }
  } catch { /* unavailable storage */ }
}


export async function sendCoinReaction(userId: number, messageId: number, amount: number) {
  const storageKey = key(userId, messageId);
  const active = inFlight.get(storageKey);
  if (active) return active;

  const request = pendingCoinReaction(userId, messageId) ?? { amount, requestId: createRequestId() };
  pending.set(storageKey, request);
  try { sessionStorage.setItem(storageKey, JSON.stringify(request)); } catch { /* private mode */ }
  const clear = () => {
    pending.delete(storageKey);
    try { sessionStorage.removeItem(storageKey); } catch { /* private mode */ }
  };
  const payment = post<CoinReactionsDTO>(`/api/messages/${messageId}/coin-reactions`, request);
  inFlight.set(storageKey, payment);
  try {
    const result = await payment;
    clear();
    return result;
  } catch (error) {
    // An authentication or throttling response can arrive before the server checks an earlier receipt.
    if (error instanceof ApiError && error.data && error.status >= 400 && error.status < 500 &&
      ![401, 408, 425, 429].includes(error.status)) clear();
    throw error;
  } finally {
    inFlight.delete(storageKey);
  }
}
