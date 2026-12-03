import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type pg from 'pg';
import type { FastifyInstance } from 'fastify';
import {
  STARTING_CHIPS,
  fairDraws,
  vpBestHold,
  vpDeal,
  vpDraw,
  vpPayout,
  type FairState,
  type StepResponse,
  type VpView,
} from '@casino/shared';
import { buildApp } from './app';
import { auditLedger } from './wallet/audit';
import { TestClient } from './test-http';
import { TEST_DB, freshDb, testEnv } from './test-helpers';

type Res = StepResponse<VpView>;
let seq = 0;
const rid = () => `vp-${Date.now()}-${++seq}`;

describe.skipIf(!TEST_DB)('vidéo poker', () => {
  let pool: pg.Pool;
  let app: FastifyInstance;
  let n = 0;
  const client = async () => {
    const c = new TestClient(app, `198.22.0.${++n}`);
    const me = await c.guest();
    return { c, id: me.id };
  };
  const deal = (c: TestClient, amount: number, extra: Record<string, unknown> = {}) =>
    c.post('/api/games/video-poker/play', { requestId: rid(), bet: { amount }, ...extra });
  const draw = (c: TestClient, r: Res, hold: number[], extra: Record<string, unknown> = {}) =>
    c.post('/api/games/video-poker/act', {
      roundId: r.roundId,
      step: 0,
      action: { hold },
      ...extra,
    });

  beforeAll(async () => {
    pool = await freshDb();
    app = await buildApp(testEnv(), { db: pool });
  });
  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  it('15 mains : solde exact, remplacements rejoués à l’identique après révélation', async () => {
    const { c } = await client();
    let balance = STARTING_CHIPS;
    const played: { r: Res; hold: number[] }[] = [];
    for (let i = 0; i < 15; i++) {
      const d = (await deal(c, 20)).json<Res>();
      expect(d).toMatchObject({ done: false, payout: null, stake: 20 });
      expect(JSON.stringify(d)).not.toContain('deck');
      // Gardes variées (le calcul du meilleur choix est lent sous mesure de couverture).
      const hold = [0, 1, 2, 3, 4].filter((k) => (i >> k) & 1);
      const r = (await draw(c, d, hold)).json<Res>();
      expect(r.done).toBe(true);
      expect(r.view.hand.filter((_, k) => hold.includes(k))).toEqual(
        d.view.hand.filter((_, k) => hold.includes(k)),
      );
      balance += r.payout! - 20;
      expect(r.balance).toBe(balance);
      played.push({ r, hold });
    }
    const revealed = (await c.post('/api/fair/rotate')).json<FairState>().revealed[0]!;
    for (const { r, hold } of played) {
      const s = vpDeal(
        { amount: 20 },
        fairDraws(revealed.serverSeed, revealed.clientSeed, r.fair!.nonce),
      );
      vpDraw(s, { hold });
      expect(s.hand).toEqual(r.view.hand);
      expect(vpPayout(s)).toBe(r.payout);
    }
    expect((await auditLedger(pool)).ok).toBe(true);
  });

  it('tirage rejoué : appliqué une fois ; décision invalide refusée', async () => {
    const { c } = await client();
    const d = (await deal(c, 10)).json<Res>();
    expect((await draw(c, d, [7])).statusCode).toBe(400);
    const [a, b] = await Promise.all([draw(c, d, [0, 1]), draw(c, d, [2])]);
    const ra = a.json<Res>();
    const rb = b.json<Res>();
    expect([ra.replayed, rb.replayed].filter(Boolean)).toHaveLength(1);
    expect(ra.view.hand).toEqual(rb.view.hand);
    expect((await deal(c, 1_001)).statusCode).toBe(400);
    expect((await auditLedger(pool)).ok).toBe(true);
  });

  it('main abandonnée 30 minutes : tirée avec le meilleur choix', async () => {
    const { c } = await client();
    const d = (await deal(c, 10)).json<Res>();
    await pool.query(`UPDATE rounds SET updated_at = now() - interval '31 minutes' WHERE id = $1`, [
      d.roundId,
    ]);
    expect(await app.casino.wallet.recoverOpenRounds(0)).toMatchObject({ settled: 1 });
    const { rows } = await pool.query<{ state: { game: { held: number[] } } }>(
      'SELECT state FROM rounds WHERE id = $1',
      [d.roundId],
    );
    expect(rows[0]!.state.game.held).toEqual(vpBestHold(d.view.hand));
    expect((await auditLedger(pool)).ok).toBe(true);
  });

  it('entraînement : 5 mains sans jetons', async () => {
    const { c, id } = await client();
    for (let i = 4; i >= 0; i--) {
      const d = (await deal(c, 100, { training: true })).json<Res>();
      expect(d).toMatchObject({ roundId: null, trainingLeft: i });
      const r = (await draw(c, d, [], { training: true })).json<Res>();
      expect(r.done).toBe(true);
    }
    expect((await deal(c, 100, { training: true })).json()).toMatchObject({
      code: 'training_done',
    });
    expect(await app.casino.wallet.balance(id)).toBe(STARTING_CHIPS);
  });
});
