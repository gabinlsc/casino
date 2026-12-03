import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type pg from 'pg';
import type { FastifyInstance } from 'fastify';
import {
  STARTING_CHIPS,
  fairDraws,
  minesPayoutFor,
  minesStart,
  type FairState,
  type MinesView,
  type StepResponse,
} from '@casino/shared';
import { buildApp } from './app';
import { auditLedger } from './wallet/audit';
import { TestClient } from './test-http';
import { TEST_DB, freshDb, testEnv } from './test-helpers';

type Res = StepResponse<MinesView>;
let seq = 0;
const rid = () => `mi-${Date.now()}-${++seq}`;

describe.skipIf(!TEST_DB)('mines', () => {
  let pool: pg.Pool;
  let app: FastifyInstance;
  let n = 0;
  const client = async () => {
    const c = new TestClient(app, `198.24.0.${++n}`);
    const me = await c.guest();
    return { c, id: me.id };
  };
  const start = (
    c: TestClient,
    bet: Record<string, unknown>,
    extra: Record<string, unknown> = {},
  ) => c.post('/api/games/mines/play', { requestId: rid(), bet, ...extra });
  const act = (
    c: TestClient,
    r: Res,
    step: number,
    action: unknown,
    extra: Record<string, unknown> = {},
  ) => c.post('/api/games/mines/act', { roundId: r.roundId, step, action, ...extra });

  beforeAll(async () => {
    pool = await freshDb();
    app = await buildApp(testEnv(), { db: pool });
  });
  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  it('parties complètes : mines secrètes, gains exacts, grilles recalculées après révélation', async () => {
    const { c } = await client();
    let balance = STARTING_CHIPS;
    const played: Res[] = [];
    for (let i = 0; i < 10; i++) {
      const r = (await start(c, { amount: 100, mines: 3 })).json<Res>();
      expect(r.view.layout).toBeNull();
      expect(JSON.stringify(r)).not.toContain('layout":[');
      // Découvrir les cases 0, 1, 2… jusqu'à 3 sûres ou une mine, puis encaisser.
      let last = r;
      let step = 0;
      for (let t = 0; !last.done && last.view.revealed.length < 3; t++)
        last = (await act(c, r, step++, { reveal: t })).json<Res>();
      if (!last.done) last = (await act(c, r, step, { cashout: true })).json<Res>();
      expect(last.done).toBe(true);
      const k = last.view.revealed.length;
      expect(last.payout).toBe(last.view.hit === null ? minesPayoutFor(100, 3, k) : 0);
      balance += last.payout! - 100;
      expect(last.balance).toBe(balance);
      played.push(last);
    }
    const revealed = (await c.post('/api/fair/rotate')).json<FairState>().revealed[0]!;
    for (const p of played)
      expect(
        minesStart(
          { amount: 100, mines: 3 },
          fairDraws(revealed.serverSeed, revealed.clientSeed, p.fair!.nonce),
        ).layout,
      ).toEqual(p.view.layout);
    expect((await auditLedger(pool)).ok).toBe(true);
  });

  it('décisions rejouées, hors séquence, impossibles', async () => {
    const { c } = await client();
    const r = (await start(c, { amount: 10, mines: 1 })).json<Res>();
    expect((await act(c, r, 0, { cashout: true })).json()).toMatchObject({
      code: 'illegal_action',
    });
    const layout = (
      await pool.query<{ l: number[] }>(
        `SELECT state->'game'->'layout' AS l FROM rounds WHERE id = $1`,
        [r.roundId],
      )
    ).rows[0]!.l;
    const safe = [...Array(25).keys()].filter((t) => !layout.includes(t));
    const [a, b] = (
      await Promise.all([act(c, r, 0, { reveal: safe[0] }), act(c, r, 0, { reveal: safe[1] })])
    ).map((x) => x.json<Res>());
    expect([a!.replayed, b!.replayed].filter(Boolean)).toHaveLength(1);
    // Une seule des deux cases est découverte ; les deux réponses montrent le même état.
    expect(a!.view.revealed).toEqual(b!.view.revealed);
    expect(a!.view.revealed).toHaveLength(1);
    const first = a!.view.revealed[0]!;
    expect((await act(c, r, 5, { reveal: safe[2] })).json()).toMatchObject({ code: 'bad_step' });
    expect((await act(c, r, 1, { reveal: first })).json()).toMatchObject({
      code: 'illegal_action',
    });
    expect((await act(c, r, 1, { cashout: true })).json<Res>().done).toBe(true);
    expect((await start(c, { amount: 10, mines: 25 })).statusCode).toBe(400);
    expect((await start(c, { amount: 5_001, mines: 3 })).json()).toMatchObject({ code: 'max_bet' });
    expect((await auditLedger(pool)).ok).toBe(true);
  });

  it('partie abandonnée sans case : mise rendue', async () => {
    const { c, id } = await client();
    const r = (await start(c, { amount: 40, mines: 5 })).json<Res>();
    await pool.query(`UPDATE rounds SET updated_at = now() - interval '31 minutes' WHERE id = $1`, [
      r.roundId,
    ]);
    expect(await app.casino.wallet.recoverOpenRounds(0)).toMatchObject({ settled: 1 });
    expect(await app.casino.wallet.balance(id)).toBe(STARTING_CHIPS);
    expect((await auditLedger(pool)).ok).toBe(true);
  });

  it('entraînement : sans jetons', async () => {
    const { c, id } = await client();
    const r = (await start(c, { amount: 100, mines: 24 }, { training: true })).json<Res>();
    expect(r).toMatchObject({ roundId: null, trainingLeft: 4 });
    const d = (await act(c, r, 0, { reveal: 12 }, { training: true })).json<Res>();
    expect(d.done).toBe(true);
    expect(await app.casino.wallet.balance(id)).toBe(STARTING_CHIPS);
  });
});
