import { parseServerEnv } from '@casino/shared';
import { buildApp } from './app';
import { createPool } from './db/pool';
import { migrate } from './db/migrations';
import { Metrics } from './metrics';
import { createRedis, redisIsUp } from './redis';
import { createServices } from './services';
import { detectChipDumping } from './poker/collusion';
import { auditLedger } from './wallet/audit';

async function main(): Promise<void> {
  const env = parseServerEnv(process.env);
  const pool = createPool(env.DATABASE_URL);
  await migrate(pool, (m) => console.log(`[db] ${m}`));
  const redis = createRedis(env.REDIS_URL, (m) => console.log(`[redis] ${m}`));
  const metrics = new Metrics();
  metrics.bind({ redisUp: () => redisIsUp(redis) });

  const services = createServices(env, pool);
  const app = await buildApp(env, { db: pool, redis, metrics, services });
  if (env.PROFILES_URL) app.log.info('profils des jeux de glsc.fr activés');
  if (env.RESULTS_FILE) app.log.info({ file: env.RESULTS_FILE }, 'résultats de games.glsc.fr');

  // ---- Reprise après panne : toute manche restée ouverte est terminée (issue déjà déterminée) ou remboursée ----
  const recovered = await services.wallet.recoverOpenRounds(0);
  if (recovered.settled || recovered.refunded)
    app.log.warn({ recovered }, 'manches reprises au démarrage');

  // ---- Tables en direct : elles tournent en permanence (horloge à 250 ms) ----
  await services.roulette.start();
  await services.blackjack.start();
  await services.pokerCash.start();
  await services.pokerSng.start();
  const tableClock = setInterval(() => {
    services.roulette.tick().catch((err: unknown) => app.log.warn({ err }, 'roulette en direct'));
    services.blackjack.tick().catch((err: unknown) => app.log.warn({ err }, 'blackjack en direct'));
    services.pokerCash.tick().catch((err: unknown) => app.log.warn({ err }, 'poker (tables)'));
    services.pokerSng.tick().catch((err: unknown) => app.log.warn({ err }, 'poker (Sit & Go)'));
  }, 250);
  tableClock.unref();
  app.addHook('onClose', (_app, done) => {
    clearInterval(tableClock);
    done();
  });

  // ---- Tâches de fond (non bloquantes, sans chevauchement) ----
  const every = (ms: number, name: string, fn: () => Promise<unknown>) => {
    let running = false;
    const t = setInterval(() => {
      if (running) return;
      running = true;
      fn()
        .catch((err: unknown) => app.log.warn({ err }, `tâche ${name}`))
        .finally(() => {
          running = false;
        });
    }, ms);
    t.unref();
  };
  // Manches abandonnées (joueur parti en pleine partie) : reprises après 30 minutes d'inactivité.
  every(60_000, 'manches abandonnées', () => services.wallet.recoverOpenRounds(30 * 60_000));
  // Poker : signalement du « chip dumping » (examen humain, rien n'est bloqué automatiquement).
  every(10 * 60_000, 'poker : chip dumping', async () => {
    const flags = await detectChipDumping(pool);
    for (const f of flags) app.log.warn({ flag: f }, 'poker : chip dumping suspecté');
  });
  // Saison mensuelle : au changement de mois (heure de Paris), palmarès puis soldes remis à 5 000.
  const season = async () => {
    const closed = await services.seasons.check();
    if (closed) app.log.info({ closed }, 'saison close, soldes remis à 5 000');
  };
  await season();
  every(60_000, 'saison', season);
  // Résultats pour games.glsc.fr : séances closes puis écriture dans results.jsonl (une fois chacune).
  if (services.results.enabled) {
    await services.results.flush();
    every(30_000, 'résultats', async () => {
      await services.results.closeSessions();
      await services.results.flush();
    });
  }
  // Audit du grand livre toutes les heures : toute anomalie est une alerte grave dans les journaux.
  every(3_600_000, 'audit du grand livre', async () => {
    const audit = await auditLedger(pool);
    if (!audit.ok) app.log.fatal({ audit }, 'GRAND LIVRE INCOHÉRENT');
  });
  // RGPD : sessions expirées, invités inaccessibles, historique ancien.
  every(3_600_000, 'purge', async () => {
    const done = await services.privacy.purge();
    app.log.info({ purge: done }, 'conservation limitée');
  });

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
