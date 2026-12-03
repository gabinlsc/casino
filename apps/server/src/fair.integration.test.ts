import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type pg from 'pg';
import type { FastifyInstance } from 'fastify';
import { fairDraws, hashSeed, roundDraws, type FairState } from '@casino/shared';
import { buildApp } from './app';
import { deriveKey, newClientSeed, seal, unseal } from './fair/seal';
import type { FairService } from './fair/service';
import { inTx } from './users/service';
import { TestClient } from './test-http';
import { TEST_DB, freshDb, testEnv } from './test-helpers';

describe('chiffrement des graines au repos', () => {
  it('aller-retour, clé dérivée stable, falsification détectée', () => {
    const k = deriveKey('x'.repeat(32), 'fair-seed-v1');
    expect(deriveKey('x'.repeat(32), 'fair-seed-v1')).toEqual(k);
    expect(deriveKey('y'.repeat(32), 'fair-seed-v1')).not.toEqual(k);
    const box = seal(k, 'secret');
    expect(unseal(k, box)).toBe('secret');
    expect(seal(k, 'secret')).not.toEqual(box); // iv aléatoire
    box[box.length - 1]! ^= 1;
    expect(() => unseal(k, box)).toThrow();
    expect(newClientSeed()).toMatch(/^[A-Za-z0-9_-]{12}$/);
  });
});

describe.skipIf(!TEST_DB)('équité prouvable côté serveur', () => {
  let pool: pg.Pool;
  let app: FastifyInstance;
  let fair: FairService;
  let n = 0;
  const client = () => new TestClient(app, `198.19.0.${++n}`);

  beforeAll(async () => {
    pool = await freshDb();
    app = await buildApp(testEnv(), { db: pool });
    fair = app.casino.fair;
  });
  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  it('la graine n’existe qu’en empreinte jusqu’à la rotation, puis se vérifie', async () => {
    const c = client();
    const { id } = await c.guest();
    const s0 = (await c.get('/api/fair')).json<FairState>();
    expect(s0).toMatchObject({ nonce: 0, revealed: [] });
    expect(s0.serverHash).toMatch(/^[0-9a-f]{64}$/);
    // Rien en clair dans la base.
    const raw = await pool.query<{ server_seed: string | null }>(
      'SELECT server_seed FROM fair_seeds WHERE user_id = $1',
      [id],
    );
    expect(raw.rows).toEqual([{ server_seed: null }]);

    // Trois parties : nonces 0, 1, 2, tirages reproductibles une fois la graine révélée.
    const played: { nonce: number; first: number }[] = [];
    for (let i = 0; i < 3; i++) {
      const d = await inTx(pool, (tx) => fair.next(tx, id));
      expect(d.serverHash).toBe(s0.serverHash);
      played.push({ nonce: d.nonce, first: d.draws.int(1_000_000) });
    }
    expect(played.map((p) => p.nonce)).toEqual([0, 1, 2]);

    const rotated = (
      await c.post('/api/fair/rotate', { clientSeed: 'ma-graine' })
    ).json<FairState>();
    expect(rotated).toMatchObject({ clientSeed: 'ma-graine', nonce: 0 });
    expect(rotated.serverHash).not.toBe(s0.serverHash);
    const old = rotated.revealed[0]!;
    expect(old).toMatchObject({ serverHash: s0.serverHash, clientSeed: s0.clientSeed, nonces: 3 });
    expect(hashSeed(old.serverSeed)).toBe(s0.serverHash);
    for (const p of played)
      expect(fairDraws(old.serverSeed, old.clientSeed, p.nonce).int(1_000_000)).toBe(p.first);

    // Rotation sans nouvelle graine client : on garde la sienne.
    const again = (await c.post('/api/fair/rotate')).json<FairState>();
    expect(again.clientSeed).toBe('ma-graine');
    expect(again.revealed).toHaveLength(2);
    expect((await c.post('/api/fair/rotate', { clientSeed: 'pas valide !' })).statusCode).toBe(400);
  });

  it('mises simultanées : chaque partie a son propre nonce', async () => {
    const { id } = await client().guest();
    const nonces = await Promise.all(
      Array.from({ length: 20 }, () => inTx(pool, async (tx) => (await fair.next(tx, id)).nonce)),
    );
    expect([...nonces].sort((a, b) => a - b)).toEqual(Array.from({ length: 20 }, (_, i) => i));
  });

  it('rotation refusée pendant une partie en cours (la graine dévoilerait la suite)', async () => {
    const c = client();
    const { id } = await c.guest();
    const round = await inTx(pool, async (tx) => {
      await fair.next(tx, id);
      return (
        await app.casino.wallet.rounds.open(tx, {
          userId: id,
          game: 'mines',
          stake: 10,
          idemKey: `${id}:mines:1`,
          state: {},
        })
      ).round;
    });
    const res = await c.post('/api/fair/rotate');
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ code: 'round_in_progress' });
    await inTx(pool, (tx) => app.casino.wallet.rounds.settle(tx, round.id, 0));
    expect((await c.post('/api/fair/rotate')).statusCode).toBe(200);
  });

  it('rotations concurrentes : une seule graine active à la fois', async () => {
    const c = client();
    const { id } = await c.guest();
    await c.get('/api/fair');
    await Promise.allSettled(Array.from({ length: 6 }, () => fair.rotate(id)));
    const { rows } = await pool.query<{ active: number; revealed: number }>(
      `SELECT count(*) FILTER (WHERE revealed_at IS NULL)::int AS active,
              count(*) FILTER (WHERE revealed_at IS NOT NULL)::int AS revealed
       FROM fair_seeds WHERE user_id = $1`,
      [id],
    );
    expect(rows[0]!.active).toBe(1);
    expect(rows[0]!.revealed).toBeGreaterThanOrEqual(1);
  });

  it('table partagée : empreinte publiée avant, graine révélée après, tirages vérifiables', async () => {
    const commit = await fair.commit('roulette-live');
    const before = await client().get(`/api/fair/rounds/${commit.id}`);
    expect(before.json()).toMatchObject({
      id: commit.id,
      game: 'roulette-live',
      serverHash: commit.serverHash,
      serverSeed: null,
      clientSeed: `roulette-live-${commit.id}`,
    });
    const pocket = (await fair.drawsFor(commit)).int(37);
    const seed = await fair.reveal(commit.id);
    expect(await fair.reveal(commit.id)).toBe(seed);
    expect(hashSeed(seed)).toBe(commit.serverHash);
    expect(roundDraws(seed, 'roulette-live', commit.id).int(37)).toBe(pocket);
    const after = (await client().get(`/api/fair/rounds/${commit.id}`)).json<{
      serverSeed: string;
    }>();
    expect(after.serverSeed).toBe(seed);
    expect((await client().get('/api/fair/rounds/999999')).statusCode).toBe(404);
    expect((await client().get('/api/fair/rounds/abc')).statusCode).toBe(400);
    await expect(fair.reveal(999_999)).rejects.toMatchObject({ code: 'no_commit' });
    await expect(fair.drawsFor({ ...commit, id: 999_999 })).rejects.toMatchObject({
      code: 'no_commit',
    });
  });

  it('graine révélée d’une partie solo, export RGPD sans la graine en cours', async () => {
    const c = client();
    const { id } = await c.guest();
    const d = await inTx(pool, (tx) => fair.next(tx, id));
    expect(await fair.revealedSeed(pool, d.seedId)).toBeNull();
    await c.post('/api/fair/rotate');
    expect(hashSeed((await fair.revealedSeed(pool, d.seedId))!)).toBe(d.serverHash);
    expect(await fair.revealedSeed(pool, 999_999)).toBeNull();
    const exp = (await c.get('/api/me/export')).json<{
      fairSeeds: { server_seed: string | null }[];
    }>();
    expect(exp.fairSeeds).toHaveLength(2);
    expect(exp.fairSeeds[1]!.server_seed).toBeNull();
    expect((await client().get('/api/fair')).statusCode).toBe(401);
  });
});
