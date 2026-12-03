import { parseServerEnv } from '@casino/shared';
import { buildApp } from './app';
import { createPool } from './db/pool';
import { migrate } from './db/migrations';
import { Metrics } from './metrics';
import { createRedis, redisIsUp } from './redis';

async function main(): Promise<void> {
  const env = parseServerEnv(process.env);
  const pool = createPool(env.DATABASE_URL);
  await migrate(pool, (m) => console.log(`[db] ${m}`));
  const redis = createRedis(env.REDIS_URL, (m) => console.log(`[redis] ${m}`));
  const metrics = new Metrics();
  metrics.bind({ redisUp: () => redisIsUp(redis) });

  const app = await buildApp(env, { db: pool, redis, metrics });
  if (env.PROFILES_URL) app.log.info('profils des jeux de glsc.fr activés');
  if (env.RESULTS_FILE) app.log.info({ file: env.RESULTS_FILE }, 'résultats de games.glsc.fr');

  // Une promesse rejetée sans gestionnaire est journalisée ; une exception non rattrapée laisse le processus dans un
  // état inconnu : on quitte, Docker redémarre le conteneur (et les manches ouvertes sont reprises au démarrage).
  process.on('unhandledRejection', (reason) =>
    app.log.error({ err: reason }, 'promesse rejetée non gérée'),
  );
  process.on('uncaughtException', (err) => {
    app.log.fatal({ err }, 'exception non rattrapée : arrêt');
    process.exit(1);
  });

  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => {
      app.log.info({ signal }, 'arrêt demandé');
      void (async () => {
        try {
          await app.close();
          redis.disconnect();
          await pool.end();
          process.exit(0);
        } catch {
          process.exit(1);
        }
      })();
    });
  }

  await app.listen({ host: env.SERVER_HOST, port: env.SERVER_PORT });
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
