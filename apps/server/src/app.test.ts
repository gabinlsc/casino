import { afterAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { HealthResponse } from '@casino/shared';
import { buildApp } from './app';
import type { Db } from './db/pool';
import { AppError } from './http-error';
import { Metrics, isPrivateIp } from './metrics';
import { testEnv } from './test-helpers';

const okDb = { query: () => Promise.resolve({ rows: [] }) } as unknown as Db;
const downDb = { query: () => Promise.reject(new Error('down')) } as unknown as Db;

describe('application (sans base)', () => {
  const apps: Awaited<ReturnType<typeof buildApp>>[] = [];
  afterAll(async () => {
    await Promise.all(apps.map((a) => a.close()));
  });
  const make = async (db: Db, metrics?: Metrics, env = testEnv()) => {
    const app = await buildApp(env, { db, ...(metrics ? { metrics } : {}) });
    apps.push(app);
    return app;
  };

  it('santé : dégradée sans Redis, base signalée', async () => {
    const app = await make(okDb);
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const body = res.json<HealthResponse>();
    expect(body.status).toBe('degraded');
    expect(body.services).toEqual({ db: 'up', redis: 'down' });
  });

  it('santé : base en panne', async () => {
    const app = await make(downDb);
    const body = (await app.inject({ method: 'GET', url: '/api/health' })).json<HealthResponse>();
    expect(body.services.db).toBe('down');
  });

  it('en-têtes de sécurité (helmet)', async () => {
    const app = await make(okDb);
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('SAMEORIGIN');
  });

  it('route inconnue : 404', async () => {
    const app = await make(okDb);
    expect((await app.inject({ method: 'GET', url: '/api/rien' })).statusCode).toBe(404);
  });

  it('/metrics : réseau privé ou jeton seulement', async () => {
    const env = testEnv({ METRICS_TOKEN: 't'.repeat(20) });
    const app = await make(okDb, new Metrics(), env);
    const local = await app.inject({ method: 'GET', url: '/metrics', remoteAddress: '127.0.0.1' });
    expect(local.statusCode).toBe(200);
    expect(local.body).toContain('casino_http_request_duration_seconds');
    expect(local.body).toContain('casino_redis_up');
    const outside = { remoteAddress: '203.0.113.9' };
    expect((await app.inject({ method: 'GET', url: '/metrics', ...outside })).statusCode).toBe(403);
    const withToken = await app.inject({
      method: 'GET',
      url: '/metrics',
      ...outside,
      headers: { authorization: `Bearer ${'t'.repeat(20)}` },
    });
    expect(withToken.statusCode).toBe(200);
  });

  it('erreurs : validation 400, applicative avec son statut, inattendue 500 sans détail', async () => {
    const app = await make(okDb);
    app.post('/zod', (req) => z.object({ n: z.number() }).parse(req.body));
    app.get('/app', () => {
      throw new AppError(409, 'déjà fait', 'dup');
    });
    app.get('/boom', () => {
      throw new Error('secret interne');
    });
    const zod = await app.inject({ method: 'POST', url: '/zod', payload: { n: 'x' } });
    expect(zod.statusCode).toBe(400);
    expect(zod.json()).toMatchObject({ error: 'requête invalide' });
    const bad = await app.inject({
      method: 'POST',
      url: '/zod',
      payload: '{',
      headers: { 'content-type': 'application/json' },
    });
    expect(bad.statusCode).toBe(400);
    expect((await app.inject({ method: 'GET', url: '/app' })).json()).toEqual({
      error: 'déjà fait',
      code: 'dup',
    });
    const boom = await app.inject({ method: 'GET', url: '/boom' });
    expect(boom.statusCode).toBe(500);
    expect(boom.body).not.toContain('secret');
  });

  it('adresses privées', () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.0.4', '172.20.0.2', '::1', 'fd00::1'])
      expect(isPrivateIp(ip)).toBe(true);
    for (const ip of ['203.0.113.9', '172.32.0.1', '8.8.8.8']) expect(isPrivateIp(ip)).toBe(false);
  });
});
