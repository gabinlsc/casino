import { Redis } from 'ioredis';

export type { Redis };

/**
 * Client Redis. Redis ne sert qu'au temps réel et aux compteurs de débit : JAMAIS de source de vérité pour un solde.
 *  - `enableOfflineQueue: false` : si Redis est injoignable, les commandes échouent tout de suite au lieu de
 *    s'empiler ; les limites de débit le laissent alors passer (skipOnError) ;
 *  - reconnexion automatique avec attente croissante, plafonnée à 2 s.
 */
export function createRedis(url: string, log: (msg: string) => void = () => {}): Redis {
  const redis = new Redis(url, {
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    retryStrategy: (times) => Math.min(times * 200, 2_000),
    connectTimeout: 3_000,
  });
  redis.on('error', (err: Error) => log(`redis: ${err.message}`));
  redis.on('ready', () => log('redis: connecté'));
  redis.on('close', () => log('redis: connexion perdue'));
  return redis;
}

export const redisIsUp = (redis: Redis): boolean => redis.status === 'ready';
