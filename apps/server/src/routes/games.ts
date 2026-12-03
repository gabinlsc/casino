import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { GameEngine } from '../games/engine';
import { requireUser } from '../plugins/session';

const params = z.object({ id: z.string().regex(/^[a-z-]{2,32}$/) });

export function registerGameRoutes(api: FastifyInstance, games: GameEngine): void {
  api.get('/games/:id', async (req, reply) => {
    void reply.header('Cache-Control', 'no-store');
    const { id } = params.parse(req.params);
    return { trainingLeft: await games.trainingLeft(requireUser(req), id) };
  });

  api.post(
    '/games/:id/play',
    { config: { rateLimit: { max: 240, timeWindow: '1 minute' } } },
    async (req) => {
      const { id } = params.parse(req.params);
      return games.play(requireUser(req), id, req.body);
    },
  );
}
