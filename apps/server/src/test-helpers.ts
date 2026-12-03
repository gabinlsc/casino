import pg from 'pg';
import { parseServerEnv, type ServerEnv } from '@casino/shared';
import { migrate } from './db/migrations';
import './db/pool';
import { createRedis, type Redis } from './redis';

export const testEnv = (extra: Record<string, string> = {}): ServerEnv =>
  parseServerEnv({
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    DATABASE_URL: 'postgres://x@localhost/x',
    REDIS_URL: 'redis://localhost:6379',
    SESSION_SECRET: 'x'.repeat(40),
    PUBLIC_URL: 'http://localhost:3000',
    ...extra,
  });

/** Bases de test réelles (CI : services Postgres et Redis). Absentes : les tests d'intégration sont ignorés. */
export const TEST_DB = process.env['TEST_DATABASE_URL'];
export const TEST_REDIS = process.env['TEST_REDIS_URL'];

/** Base de test vidée puis migrée. */
export async function freshDb(url = TEST_DB!): Promise<pg.Pool> {
  const pool = new pg.Pool({ connectionString: url, max: 30 });
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await migrate(pool);
  return pool;
}

/** Redis de test vidé, prêt. */
export async function freshRedis(url = TEST_REDIS!): Promise<Redis> {
  const redis = createRedis(url);
  await new Promise<void>((resolve) => redis.once('ready', () => resolve()));
  await redis.flushdb();
  return redis;
}
