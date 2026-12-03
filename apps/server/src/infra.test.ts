import { describe, expect, it } from 'vitest';
import { createPool } from './db/pool';
import { AppError, unauthorized } from './http-error';
import { Metrics } from './metrics';

describe('briques d’infrastructure', () => {
  it('pool Postgres : une erreur sur un client inactif ne fait pas tomber le processus', async () => {
    const pool = createPool('postgres://x:y@127.0.0.1:1/z');
    expect(() => pool.emit('error', new Error('idle'))).not.toThrow();
    await pool.end();
  });

  it('erreur « connexion requise »', () => {
    const e = unauthorized();
    expect(e).toBeInstanceOf(AppError);
    expect(e.status).toBe(401);
    expect(e.code).toBe('unauthorized');
  });

  it('métriques : sondes branchées après coup', async () => {
    const m = new Metrics();
    m.bind({ online: () => 7, redisUp: () => true });
    const out = await m.render();
    expect(out).toMatch(/casino_ws_clients 7/);
    expect(out).toMatch(/casino_redis_up 1/);
  });
});
