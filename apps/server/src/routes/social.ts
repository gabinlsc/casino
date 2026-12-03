import { BOARDS, type BoardId } from '@casino/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { AppError } from '../http-error';
import { requireUser } from '../plugins/session';
import type { BoardService } from '../social/boards';
import type { RewardService } from '../social/rewards';
import type { WalletService } from '../wallet/service';

const boardQuery = z.object({
  game: z.string().max(40).optional(),
  metric: z.enum(['mult', 'chips']).optional(),
});
const idParam = z.object({ id: z.string().max(40) });

export function registerSocialRoutes(
  api: FastifyInstance,
  deps: { boards: BoardService; rewards: RewardService; wallet: WalletService },
): void {
  /** Classements : publics ; mon rang dans l'onglet demandé si je suis connecté. */
  api.get('/leaderboards/seasons', async (_req, reply) => {
    void reply.header('Cache-Control', 'no-store');
    return { seasons: await deps.boards.seasons() };
  });

  api.get('/leaderboards/:board', async (req, reply) => {
    void reply.header('Cache-Control', 'no-store');
    const { board } = req.params as { board: string };
    if (!(BOARDS as readonly string[]).includes(board))
      throw new AppError(404, 'classement inconnu', 'no_board');
    const q = boardQuery.safeParse(req.query);
    if (!q.success) throw new AppError(400, 'paramètres invalides', 'bad_request');
    return deps.boards.board(req.userId, board as BoardId, {
      ...(q.data.game ? { game: q.data.game } : {}),
      ...(q.data.metric ? { metric: q.data.metric } : {}),
    });
  });

  api.get('/rewards', async (req, reply) => {
    void reply.header('Cache-Control', 'no-store');
    return deps.rewards.view(requireUser(req));
  });

  api.post('/rewards/challenges/:id/claim', async (req) => {
    const userId = requireUser(req);
    const { id } = idParam.parse(req.params);
    const got = await deps.rewards.claimChallenge(userId, id);
    return {
      ...got,
      rewards: await deps.rewards.view(userId),
      wallet: await deps.wallet.view(userId),
    };
  });

  api.post('/rewards/achievements/:id/claim', async (req) => {
    const userId = requireUser(req);
    const { id } = idParam.parse(req.params);
    const got = await deps.rewards.claimAchievement(userId, id);
    return {
      ...got,
      rewards: await deps.rewards.view(userId),
      wallet: await deps.wallet.view(userId),
    };
  });
}
