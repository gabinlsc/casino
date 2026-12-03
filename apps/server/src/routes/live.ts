import type { FastifyInstance } from 'fastify';
import { BLACKJACK_LIVE, ROULETTE_LIVE } from '@casino/shared';
import type { GameEngine } from '../games/engine';
import type { LiveBlackjack } from '../live/blackjack';
import type { LiveRoulette } from '../live/roulette';
import { requireUser } from '../plugins/session';

export function registerLiveRoutes(
  api: FastifyInstance,
  deps: { roulette: LiveRoulette; blackjack: LiveBlackjack; games: GameEngine },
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

  api.get(`/live/${BLACKJACK_LIVE}`, async (req, reply) => {
    void reply.header('Cache-Control', 'no-store');
    const view = deps.blackjack.view();
    if (!req.userId) return { view, mine: null, trainingLeft: 0 };
    return {
      view,
      mine: await deps.blackjack.mine(req.userId),
      trainingLeft: await deps.games.trainingLeft(req.userId, BLACKJACK_LIVE),
    };
  });

  api.post(
    `/live/${BLACKJACK_LIVE}/sit`,
    { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } },
    async (req) => deps.blackjack.sit(requireUser(req), req.body),
  );

  api.post(
    `/live/${BLACKJACK_LIVE}/act`,
    { config: { rateLimit: { max: 240, timeWindow: '1 minute' } } },
    async (req) => deps.blackjack.act(requireUser(req), req.body),
  );
}
