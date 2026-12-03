import type { FastifyInstance } from 'fastify';
import { POKER_CASH, POKER_SNG, TRAINING_GAMES } from '@casino/shared';
import { z } from 'zod';
import type { Db } from '../db/pool';
import type { GameEngine } from '../games/engine';
import { inTx, type UserService } from '../users/service';
import { AppError } from '../http-error';
import { requireUser } from '../plugins/session';
import type { PokerCash } from '../poker/cash';
import type { PokerHistory } from '../poker/history';
import type { PokerSng } from '../poker/sng';
import type { PokerTable } from '../poker/table';

/** Poker : tables d'argent fictif et Sit & Go. Regarder est libre ; jouer est réservé aux profils glsc.fr. */
export function registerPokerRoutes(
  api: FastifyInstance,
  deps: {
    cash: PokerCash;
    sng: PokerSng;
    history: PokerHistory;
    games: GameEngine;
    users: UserService;
    db: Db;
    ipTag: (ip: string) => string;
  },
): void {
  const find = (id: string): PokerTable => {
    const t = deps.cash.tables.get(id) ?? deps.sng.table(id);
    if (!t) throw new AppError(404, 'table inconnue', 'no_table');
    return t;
  };
  const limited = (max: number) => ({ config: { rateLimit: { max, timeWindow: '1 minute' } } });

  api.get('/poker', async (req, reply) => {
    void reply.header('Cache-Control', 'no-store');
    const training = req.userId
      ? {
          [POKER_CASH]: await deps.games.trainingLeft(req.userId, POKER_CASH),
          [POKER_SNG]: await deps.games.trainingLeft(req.userId, POKER_SNG),
        }
      : null;
    return { cash: deps.cash.views(), sng: deps.sng.lobby(req.userId ?? undefined), training };
  });

  api.get<{ Params: { id: string } }>('/poker/tables/:id', async (req, reply) => {
    void reply.header('Cache-Control', 'no-store');
    const t = find(req.params.id);
    return { view: t.view(), mine: req.userId ? await t.mine(req.userId) : null };
  });

  api.post<{ Params: { id: string } }>('/poker/tables/:id/sit', limited(30), async (req) =>
    deps.cash.sit(requireUser(req), req.params.id, req.body, deps.ipTag(req.ip)),
  );
  api.post<{ Params: { id: string } }>('/poker/tables/:id/top-up', limited(30), async (req) =>
    deps.cash.topUp(requireUser(req), req.params.id, req.body),
  );
  api.post<{ Params: { id: string } }>('/poker/tables/:id/leave', limited(30), async (req) =>
    deps.cash.leave(requireUser(req), req.params.id),
  );
  api.post<{ Params: { id: string } }>('/poker/tables/:id/act', limited(240), async (req) =>
    find(req.params.id).act(requireUser(req), req.body),
  );
  api.post<{ Params: { id: string } }>('/poker/tables/:id/sit-out', limited(60), async (req) =>
    deps.cash.sitOut(requireUser(req), req.params.id, req.body),
  );
  api.get('/poker/hands', async (req, reply) => {
    void reply.header('Cache-Control', 'no-store');
    return { hands: await deps.history.list(requireUser(req)) };
  });
  api.post<{ Params: { id: string } }>('/poker/tables/:id/back', limited(60), async (req) =>
    find(req.params.id).back(requireUser(req)),
  );

  api.post(`/poker/${POKER_SNG}/register`, limited(30), async (req) =>
    deps.sng.register(requireUser(req), req.body, deps.ipTag(req.ip)),
  );
  api.post(`/poker/${POKER_SNG}/unregister`, limited(30), async (req) =>
    deps.sng.unregister(requireUser(req)),
  );

  // Entraînement : une main contre des robots, jouée dans le navigateur (aucun jeton en jeu). Le serveur ne fait que
  // décompter les 5 parties gratuites, comme pour les autres jeux. Ouvert aux invités.
  const practiceSchema = z.object({ game: z.enum([POKER_CASH, POKER_SNG]) });
  api.post('/poker/practice', limited(60), async (req) => {
    const userId = requireUser(req);
    const { game } = practiceSchema.parse(req.body);
    const used = await inTx(deps.db, async (tx) => {
      await deps.users.assertCanPlay(userId, tx);
      return deps.games.useTraining(tx, userId, game);
    });
    return { trainingLeft: TRAINING_GAMES - used };
  });
}
