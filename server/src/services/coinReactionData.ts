import type { CoinReactionSummary } from '@timba/shared';
import { db } from '../db.js';

export function isCoinReactionPost(chatType: string | undefined, message: { kind: string; thread_id: number | null }): boolean {
  return chatType === 'channel' && message.thread_id === null && message.kind !== 'service';
}

/** Aggregate a page at once; keep this module independent of serialization and bank services. */
export function coinReactionSummaries(messageIds: number[], viewerId?: number): Map<number, CoinReactionSummary> {
  const result = new Map<number, CoinReactionSummary>();
  if (!messageIds.length) return result;
  const rows = db.prepare(`SELECT message_id, SUM(amount) total, COUNT(DISTINCT user_id) contributors,
    SUM(CASE WHEN user_id = ? THEN amount ELSE 0 END) mine
    FROM message_coin_reactions WHERE message_id IN (${messageIds.map(() => '?').join(',')}) GROUP BY message_id`)
    .all(viewerId ?? null, ...messageIds) as { message_id: number; total: number; contributors: number; mine: number }[];
  for (const r of rows) result.set(r.message_id, {
    total: r.total, contributors: r.contributors, ...(viewerId === undefined ? {} : { mine: r.mine }),
  });
  return result;
}
