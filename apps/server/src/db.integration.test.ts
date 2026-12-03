import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type pg from 'pg';
import type { HealthResponse } from '@casino/shared';
import { buildApp } from './app';
import { MIGRATIONS, migrate } from './db/migrations';
import type { Redis } from './redis';
import { TEST_DB, TEST_REDIS, freshDb, freshRedis, testEnv } from './test-helpers';

describe.skipIf(!TEST_DB || !TEST_REDIS)('base et Redis réels', () => {
  let pool: pg.Pool;
  let redis: Redis;
  beforeAll(async () => {
    pool = await freshDb();
    redis = await freshRedis();
  });
  afterAll(async () => {
    redis.disconnect();
    await pool.end();
  });

  it('migrations : appliquées une fois, rejouables, sous verrou même en parallèle', async () => {
    const { rows } = await pool.query<{ id: string }>('SELECT id FROM schema_migrations');
    expect(rows.map((r) => r.id)).toEqual(MIGRATIONS.map((m) => m.id));
    const again = await Promise.all([migrate(pool), migrate(pool), migrate(pool)]);
    expect(again.flat()).toEqual([]);
  });

  it('migration en erreur : annulée, rien d’enregistré', async () => {
    await expect(
      migrate(pool, () => {}, [{ id: '999_bad', sql: 'CREATE TABLE x(); SELECT nope;' }]),
    ).rejects.toThrow();
    const { rowCount } = await pool.query("SELECT 1 FROM schema_migrations WHERE id = '999_bad'");
    expect(rowCount).toBe(0);
    const t = await pool.query<{ t: string | null }>("SELECT to_regclass('public.x') AS t");
    expect(t.rows[0]?.t).toBeNull();
  });

  it('santé : ok avec base et Redis', async () => {
    const app = await buildApp(testEnv(), { db: pool, redis });
    const body = (await app.inject({ method: 'GET', url: '/api/health' })).json<HealthResponse>();
    expect(body).toMatchObject({ status: 'ok', services: { db: 'up', redis: 'up' } });
    await app.close();
  });
});

describe.skipIf(!TEST_REDIS)('client Redis', () => {
  it('journalise connexion, erreurs et coupures', async () => {
    const { createRedis } = await import('./redis');
    const logs: string[] = [];
    const redis = createRedis(TEST_REDIS!, (m) => logs.push(m));
    await new Promise<void>((r) => redis.once('ready', () => r()));
    redis.emit('error', new Error('test'));
    redis.disconnect();
    await new Promise((r) => setTimeout(r, 50));
    expect(logs).toEqual(['redis: connecté', 'redis: test', 'redis: connexion perdue']);
  });
});
