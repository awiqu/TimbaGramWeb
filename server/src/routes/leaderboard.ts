import { gameScoreSchema } from '@timba/shared';
import type { FastifyInstance } from 'fastify';
import { rateLimit, requireAuth } from '../auth.js';
import { forbidden } from '../errors.js';
import { leaderboard, submitScore } from '../leaderboard.js';
import { isPremium } from '../serialize.js';
import { txt } from '../strings.js';
import { parse } from '../util.js';

/** The monthly top 5 of the mini-games. Everyone can look; only Премиум players, who can play, send results. */
export default async function leaderboardRoutes(app: FastifyInstance) {
  app.get<{ Params: { game: string } }>('/api/games/:game/leaderboard', { preHandler: requireAuth }, async (req) =>
    leaderboard(req.params.game, req.auth.user),
  );

  app.post('/api/games/score', { preHandler: requireAuth }, async (req) => {
    rateLimit(`game-score:${req.auth.user.id}`, 60, 60_000);
    if (!isPremium(req.auth.user)) throw forbidden(txt.leaderboard.premiumOnly, 'premium_required');
    const { game, score } = parse(gameScoreSchema, req.body);
    submitScore(req.auth.user.id, game, score);
    return { ok: true };
  });
}
