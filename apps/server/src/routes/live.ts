import type { FastifyInstance } from 'fastify';
import { ROULETTE_LIVE } from '@casino/shared';
import type { GameEngine } from '../games/engine';
import type { LiveRoulette } from '../live/roulette';
import { requireUser } from '../plugins/session';

export function registerLiveRoutes(
  api: FastifyInstance,
  deps: { roulette: LiveRoulette; games: GameEngine },
): void {
  api.get(`/live/${ROULETTE_LIVE}`, async (req, reply) => {
    void reply.header('Cache-Control', 'no-store');
    const view = deps.roulette.view();
    if (!req.userId) return { view, mine: null, trainingLeft: 0 };
    return {
      view,
      mine: await deps.roulette.mine(req.userId),
      trainingLeft: await deps.games.trainingLeft(req.userId, ROULETTE_LIVE),
    };
  });

  api.post(
    `/live/${ROULETTE_LIVE}/bet`,
    { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } },
    async (req) => deps.roulette.bet(requireUser(req), req.body),
  );
}
