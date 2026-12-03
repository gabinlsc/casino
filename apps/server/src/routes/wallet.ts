import type { FastifyInstance } from 'fastify';
import { requireUser } from '../plugins/session';
import type { WalletService } from '../wallet/service';

export function registerWalletRoutes(api: FastifyInstance, wallet: WalletService): void {
  api.get('/wallet', async (req, reply) => {
    void reply.header('Cache-Control', 'no-store');
    return wallet.view(requireUser(req));
  });

  api.get('/wallet/history', async (req, reply) => {
    void reply.header('Cache-Control', 'no-store');
    return { items: await wallet.history(requireUser(req)) };
  });

  api.post('/wallet/daily', async (req) => {
    const userId = requireUser(req);
    const got = await wallet.claimDaily(userId);
    return { ...got, wallet: await wallet.view(userId) };
  });

  api.post('/wallet/refill', async (req) => {
    const userId = requireUser(req);
    const got = await wallet.refill(userId);
    return { ...got, wallet: await wallet.view(userId) };
  });
}
