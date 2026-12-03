import Fastify, { type FastifyInstance } from 'fastify';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import { ZodError } from 'zod';
import { type HealthResponse, type ServerEnv } from '@casino/shared';
import type { Db } from './db/pool';
import { AppError } from './http-error';
import { isPrivateIp, type Metrics } from './metrics';
import { redisIsUp, type Redis } from './redis';
import { registerSession } from './plugins/session';
import { registerAccountRoutes } from './routes/account';
import { registerWalletRoutes } from './routes/wallet';
import { registerFairRoutes } from './routes/fair';
import { registerGameRoutes } from './routes/games';
import { registerLiveRoutes } from './routes/live';
import { registerPokerRoutes } from './routes/poker';
import { registerSocialRoutes } from './routes/social';
import { attachLiveHub } from './live/hub';
import { createServices, type Services } from './services';

declare module 'fastify' {
  interface FastifyInstance {
    /** Services métier (accès direct dans les tests). */
    casino: Services;
  }
}

const VERSION = process.env['APP_VERSION'] ?? 'dev';

export interface AppDeps {
  db: Db;
  /** Temps réel et compteurs de débit partagés. Absent : compteurs en mémoire. */
  redis?: Redis;
  /** Métriques Prometheus (exposées sur /metrics, réseau privé uniquement). */
  metrics?: Metrics;
  /** Services déjà assemblés (sinon créés ici). */
  services?: Services;
  /** Injectable pour simuler le service de profils glsc.fr dans les tests. */
  fetchImpl?: typeof fetch;
}

/** Fabrique l'application Fastify, séparée de `index.ts` pour être testée avec `app.inject()` sans ouvrir de port. */
export async function buildApp(env: ServerEnv, deps: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({
    logger: {
      level: env.NODE_ENV === 'test' ? 'silent' : env.LOG_LEVEL,
      // Aucun secret ni cookie dans les journaux.
      redact: ['req.headers.authorization', 'req.headers.cookie'],
    },
    // Derrière nginx ou Caddy, qui ÉCRASENT X-Forwarded-For avec l'IP réelle (limites de débit).
    trustProxy: true,
    bodyLimit: 16_384,
  });

  await app.register(helmet);
  // Plafond global ; des limites plus strictes sont posées route par route.
  await app.register(rateLimit, {
    global: true,
    max: 600,
    timeWindow: '1 minute',
    // Par joueur quand il est connecté (un réseau partagé ne doit pas se bloquer lui-même), par IP sinon.
    hook: 'preHandler',
    keyGenerator: (req) => (req as { userId?: string | null }).userId ?? req.ip,
    ...(deps.redis ? { redis: deps.redis, nameSpace: 'rl:' } : {}),
    // Redis tombé : on laisse passer plutôt que de refuser tout le trafic.
    skipOnError: true,
    errorResponseBuilder: (_req, ctx) => {
      const s = Math.max(1, Math.ceil(ctx.ttl / 1000));
      const wait = s < 60 ? `${s} s` : `${Math.ceil(s / 60)} min`;
      return new AppError(429, `trop de requêtes : réessaie dans ${wait}`, 'rate_limited');
    },
  });

  const services = deps.services ?? createServices(env, deps.db);
  app.decorate('casino', services);
  await registerSession(app, env, deps.db);

  const metrics = deps.metrics;
  if (metrics) {
    // Durée par route (le motif, pas l'URL brute : cardinalité bornée).
    app.addHook('onResponse', (req, reply, done) => {
      metrics.observeHttp(
        req.method,
        req.routeOptions.url ?? 'inconnue',
        reply.statusCode,
        reply.elapsedTime / 1000,
      );
      done();
    });
    // /metrics n'est PAS sous /api et n'est jamais exposé par le proxy : réseau privé ou jeton seulement.
    app.get('/metrics', async (req, reply) => {
      const bearer = req.headers.authorization?.replace(/^Bearer /, '');
      const allowed = isPrivateIp(req.ip) || (!!env.METRICS_TOKEN && bearer === env.METRICS_TOKEN);
      if (!allowed) return reply.code(403).send({ error: 'interdit' });
      return reply.type(metrics.registry.contentType).send(await metrics.render());
    });
  }

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof ZodError) {
      return reply.code(400).send({ error: 'requête invalide', issues: err.issues });
    }
    if (err instanceof AppError) {
      return reply.code(err.status).send({ error: err.message, code: err.code });
    }
    // Erreurs HTTP des plugins (429, JSON invalide…) : leur statut est conservé.
    const { statusCode, message } = err as { statusCode?: number; message?: string };
    if (statusCode && statusCode < 500) return reply.code(statusCode).send({ error: message });
    req.log.error({ err }, 'erreur non gérée');
    return reply.code(500).send({ error: 'erreur interne' });
  });

  await app.register(
    (api, _opts, done) => {
      api.get('/health', async (_req, reply): Promise<HealthResponse> => {
        void reply.header('Cache-Control', 'no-store');
        const dbUp = await deps.db.query('SELECT 1').then(
          () => true,
          () => false,
        );
        const redisUp = deps.redis ? redisIsUp(deps.redis) : false;
        return {
          status: dbUp && redisUp ? 'ok' : 'degraded',
          uptimeSeconds: Math.round(process.uptime()),
          version: VERSION,
          services: { db: dbUp ? 'up' : 'down', redis: redisUp ? 'up' : 'down' },
        };
      });
      registerAccountRoutes(api, {
        db: deps.db,
        env,
        users: services.users,
        privacy: services.privacy,
        ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}),
        meExtras: async (userId) => ({ wallet: await services.wallet.view(userId) }),
      });
      registerWalletRoutes(api, services.wallet);
      registerFairRoutes(api, services.fair);
      registerGameRoutes(api, services.games);
      registerPokerRoutes(api, {
        cash: services.pokerCash,
        sng: services.pokerSng,
        history: services.pokerHistory,
        ipTag: services.ipTag,
        games: services.games,
        users: services.users,
        db: deps.db,
      });
      registerSocialRoutes(api, {
        boards: services.boards,
        rewards: services.rewards,
        wallet: services.wallet,
      });
      registerLiveRoutes(api, {
        roulette: services.roulette,
        blackjack: services.blackjack,
        games: services.games,
      });
      done();
    },
    { prefix: '/api' },
  );

  attachLiveHub(app, {
    db: deps.db,
    publicUrl: env.PUBLIC_URL,
    chat: services.chat,
    tables: services.liveTable,
    bindEmit: services.bindLive,
    presence: services.presence,
  });
  return app;
}
