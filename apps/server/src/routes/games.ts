import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { GameEngine } from '../games/engine';
import { requireUser } from '../plugins/session';

const params = z.object({ id: z.string().regex(/^[a-z-]{2,32}$/) });

export function registerGameRoutes(api: FastifyInstance, games: GameEngine): void {
  api.get('/games/:id', async (req, reply) => {
    void reply.header('Cache-Control', 'no-store');
    const { id } = params.parse(req.params);
    const user = requireUser(req);
    return {
      trainingLeft: await games.trainingLeft(user, id),
      ...(games.isStep(id) ? { current: await games.current(user, id) } : {}),
    };
  });

  api.post(
    '/games/:id/play',
    { config: { rateLimit: { max: 240, timeWindow: '1 minute' } } },
    async (req) => {
      const { id } = params.parse(req.params);
      const user = requireUser(req);
      return games.isStep(id) ? games.start(user, id, req.body) : games.play(user, id, req.body);
    },
  );

  api.post(
    '/games/:id/act',
    { config: { rateLimit: { max: 600, timeWindow: '1 minute' } } },
    async (req) => {
      const { id } = params.parse(req.params);
      return games.act(requireUser(req), id, req.body);
    },
  );
}
