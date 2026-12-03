import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { rotateSeedSchema } from '@casino/shared';
import type { FairService } from '../fair/service';
import { AppError } from '../http-error';
import { requireUser } from '../plugins/session';

const idParam = z.object({ id: z.coerce.number().int().positive() });

export function registerFairRoutes(api: FastifyInstance, fair: FairService): void {
  /** Graine en cours (empreinte seulement), graine client, nonce, graines déjà révélées. */
  api.get('/fair', async (req, reply) => {
    void reply.header('Cache-Control', 'no-store');
    return fair.state(requireUser(req));
  });

  /** Rotation : révèle la graine en cours, en engage une nouvelle ; change la graine client si demandé. */
  api.post(
    '/fair/rotate',
    { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } },
    async (req) => {
      const body = rotateSeedSchema.parse(req.body ?? {});
      return fair.rotate(requireUser(req), body.clientSeed);
    },
  );

  /** Manche d'une table partagée : publique (empreinte, puis graine une fois la manche finie). */
  api.get('/fair/rounds/:id', async (req) => {
    const { id } = idParam.parse(req.params);
    const view = await fair.commitView(id);
    if (!view) throw new AppError(404, 'manche introuvable', 'no_commit');
    return view;
  });
}
