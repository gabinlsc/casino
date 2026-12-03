import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type pg from 'pg';
import type { FastifyInstance } from 'fastify';
import {
  STARTING_CHIPS,
  OCEAN,
  bacBetSchema,
  playBaccarat,
  fairDraws,
  playSlots,
  roulettePayout,
  spinRoulette,
  type FairState,
  type PlayResponse,
  type RouletteOutcome,
  type SlotOutcome,
  type BacOutcome,
  diceBetSchema,
  playDice,
  type DiceOutcome,
  WHEELS,
  playWheel,
  wheelBetSchema,
  type WheelOutcome,
  PLINKO_TABLES,
  playPlinko,
  type PlinkoOutcome,
} from '@casino/shared';
import { buildApp } from './app';
import { auditLedger } from './wallet/audit';
import { TestClient } from './test-http';
import { TEST_DB, freshDb, testEnv } from './test-helpers';

type Res = PlayResponse<RouletteOutcome>;
const RED = { key: '1-3-5-7-9-12-14-16-18-19-21-23-25-27-30-32-34-36', amount: 100 };
let seq = 0;
const rid = () => `req-${Date.now()}-${++seq}`;

describe.skipIf(!TEST_DB)('moteur de jeu : roulette', () => {
  let pool: pg.Pool;
  let app: FastifyInstance;
  let n = 0;
  const client = async () => {
    const c = new TestClient(app, `198.20.0.${++n}`);
    const me = await c.guest();
    return { c, id: me.id };
  };
  const spin = (c: TestClient, bets: unknown, extra: Record<string, unknown> = {}) =>
    c.post('/api/games/roulette/play', { requestId: rid(), bet: { bets }, ...extra });

  beforeAll(async () => {
    pool = await freshDb();
    app = await buildApp(testEnv(), { db: pool });
  });
  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  it('une partie : mise, tirage, gain, solde exact, vérifiable après révélation', async () => {
    const { c } = await client();
    const results: Res[] = [];
    let balance = STARTING_CHIPS;
    for (let i = 0; i < 10; i++) {
      const res = await spin(c, [RED, { key: '17', amount: 10 }]);
      expect(res.statusCode).toBe(200);
      const r = res.json<Res>();
      expect(r.stake).toBe(110);
      balance += r.payout - r.stake;
      expect(r.balance).toBe(balance);
      expect(r.fair?.nonce).toBe(i);
      results.push(r);
    }
    const revealed = (await c.post('/api/fair/rotate')).json<FairState>().revealed[0]!;
    for (const r of results) {
      const pocket = spinRoulette(
        fairDraws(revealed.serverSeed, revealed.clientSeed, r.fair!.nonce),
      );
      expect(r.outcome.pocket).toBe(pocket);
      expect(r.payout).toBe(roulettePayout({ bets: [RED, { key: '17', amount: 10 }] }, pocket));
    }
    const plays = await pool.query('SELECT count(*)::int AS n FROM plays');
    expect(plays.rows[0]).toEqual({ n: 10 });
    expect((await auditLedger(pool)).ok).toBe(true);
  });

  it('la même requête rejouée (même en parallèle) : un seul débit, même résultat', async () => {
    const { c } = await client();
    const body = { requestId: rid(), bet: { bets: [{ key: '0', amount: 500 }] } };
    const all = await Promise.all(
      Array.from({ length: 8 }, () => c.post('/api/games/roulette/play', body)),
    );
    const res = all.map((r) => r.json<Res>());
    expect(new Set(res.map((r) => r.roundId)).size).toBe(1);
    expect(res.filter((r) => !r.replayed)).toHaveLength(1);
    const first = res.find((r) => !r.replayed)!;
    const final = STARTING_CHIPS - 500 + first.payout;
    expect(first.balance).toBe(final);
    expect(res.every((r) => r.outcome.pocket === res[0]!.outcome.pocket)).toBe(true);
    const again = (await c.post('/api/games/roulette/play', body)).json<Res>();
    expect(again).toMatchObject({ replayed: true, balance: final });
  });

  it('mises refusées : maximum, inexistante, solde insuffisant, jeu inconnu', async () => {
    const { c } = await client();
    const max = await spin(c, [{ key: '7', amount: 10_001 }]);
    expect(max.statusCode).toBe(400);
    expect(max.json()).toMatchObject({ code: 'max_bet' });
    // Plusieurs mises qui, ensemble, dépassent le maximum.
    expect((await spin(c, [RED, { ...RED, amount: 9_950 }])).statusCode).toBe(400);
    expect((await spin(c, [{ key: '3-4', amount: 10 }])).statusCode).toBe(400);
    expect((await spin(c, [{ key: '7', amount: -5 }])).statusCode).toBe(400);
    expect((await spin(c, [])).statusCode).toBe(400);
    expect((await c.post('/api/games/roulette/play', { bet: { bets: [RED] } })).statusCode).toBe(
      400,
    );
    const poor = await spin(c, [{ key: '7', amount: 6_000 }]);
    expect(poor.statusCode).toBe(409);
    expect(poor.json()).toMatchObject({ code: 'insufficient_funds' });
    expect((await c.post('/api/games/nope/play', { requestId: rid(), bet: {} })).statusCode).toBe(
      404,
    );
    expect(
      (await new TestClient(app, '198.20.1.1').post('/api/games/roulette/play', {})).statusCode,
    ).toBe(401);
    expect(
      await app.casino.wallet.balance(
        (await c.get('/api/me')).json<{ user: { id: string } }>().user.id,
      ),
    ).toBe(STARTING_CHIPS);
  });

  it('jeu responsable : refusé pendant une pause, temps de jeu compté', async () => {
    const { c, id } = await client();
    expect((await spin(c, [RED])).statusCode).toBe(200);
    const t = await pool.query('SELECT count(*)::int AS n FROM play_time WHERE user_id = $1', [id]);
    expect(t.rows[0]).toEqual({ n: 1 });
    await c.post('/api/me/pause', { kind: '24h' });
    const res = await spin(c, [RED]);
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ code: 'paused' });
  });

  it('entraînement : 5 parties gratuites, sans jetons ni statistiques', async () => {
    const { c, id } = await client();
    expect((await c.get('/api/games/roulette')).json()).toEqual({ trainingLeft: 5 });
    for (let i = 4; i >= 0; i--) {
      const r = (await spin(c, [RED], { training: true })).json<Res>();
      expect(r).toMatchObject({
        roundId: null,
        fair: null,
        trainingLeft: i,
        balance: STARTING_CHIPS,
      });
    }
    const sixth = await spin(c, [RED], { training: true });
    expect(sixth.statusCode).toBe(409);
    expect(sixth.json()).toMatchObject({ code: 'training_done' });
    const plays = await pool.query('SELECT count(*)::int AS n FROM plays WHERE user_id = $1', [id]);
    expect(plays.rows[0]).toEqual({ n: 0 });
    expect(await app.casino.wallet.balance(id)).toBe(STARTING_CHIPS);
    const exp = (await c.get('/api/me/export')).json<{ training: unknown[]; plays: unknown[] }>();
    expect(exp.training).toEqual([{ game: 'roulette', used: 5 }]);
  });

  it('machines à sous : mise totale = 20 lignes, gain recalculable, maximum par machine', async () => {
    const { c } = await client();
    let balance = STARTING_CHIPS;
    const results: PlayResponse<SlotOutcome>[] = [];
    for (let i = 0; i < 30; i++) {
      const res = await c.post('/api/games/slots-ocean/play', {
        requestId: rid(),
        bet: { lineBet: 2 },
      });
      expect(res.statusCode).toBe(200);
      const r = res.json<PlayResponse<SlotOutcome>>();
      expect(r.stake).toBe(40);
      balance += r.payout - 40;
      expect(r.balance).toBe(balance);
      results.push(r);
    }
    const revealed = (await c.post('/api/fair/rotate')).json<FairState>().revealed[0]!;
    for (const r of results) {
      const again = playSlots(
        OCEAN,
        { lineBet: 2 },
        fairDraws(revealed.serverSeed, revealed.clientSeed, r.fair!.nonce),
      );
      expect(r.outcome).toEqual(again.outcome);
      expect(r.payout).toBe(again.payout);
    }
    // 51 × 20 = 1 020 > 1 000 jetons.
    const max = await c.post('/api/games/slots-fruits/play', {
      requestId: rid(),
      bet: { lineBet: 51 },
    });
    expect(max.json()).toMatchObject({ code: 'max_bet' });
    const ok = await c.post('/api/games/slots-space/play', {
      requestId: rid(),
      bet: { lineBet: 50 },
    });
    expect(ok.json()).toMatchObject({ stake: 1_000 });
    expect((await c.get('/api/games/slots-fruits')).json()).toEqual({ trainingLeft: 5 });
    expect((await auditLedger(pool)).ok).toBe(true);
  });

  it('baccarat : mises multiples, gain recalculable, commission en jetons entiers', async () => {
    const { c } = await client();
    const bet = { player: 30, banker: 40, tie: 10, 'player-pair': 10 };
    let balance = STARTING_CHIPS;
    const results: PlayResponse<BacOutcome>[] = [];
    for (let i = 0; i < 20; i++) {
      const r = (await c.post('/api/games/baccarat/play', { requestId: rid(), bet })).json<
        PlayResponse<BacOutcome>
      >();
      expect(r.stake).toBe(90);
      expect(Number.isInteger(r.payout)).toBe(true);
      balance += r.payout - 90;
      expect(r.balance).toBe(balance);
      results.push(r);
    }
    const revealed = (await c.post('/api/fair/rotate')).json<FairState>().revealed[0]!;
    for (const r of results) {
      const again = playBaccarat(
        bacBetSchema.parse(bet),
        fairDraws(revealed.serverSeed, revealed.clientSeed, r.fair!.nonce),
      );
      expect(r.outcome).toEqual(again.outcome);
      expect(r.payout).toBe(again.payout);
    }
    const odd = await c.post('/api/games/baccarat/play', { requestId: rid(), bet: { banker: 30 } });
    expect(odd.statusCode).toBe(400);
    expect((await auditLedger(pool)).ok).toBe(true);
  });

  it('dés : gain recalculable, bornes de la chance, mise maximale', async () => {
    const { c } = await client();
    const bet = { amount: 100, chance: 4_000, over: true };
    let balance = STARTING_CHIPS;
    const results: PlayResponse<DiceOutcome>[] = [];
    for (let i = 0; i < 20; i++) {
      const r = (await c.post('/api/games/dice/play', { requestId: rid(), bet })).json<
        PlayResponse<DiceOutcome>
      >();
      expect(r.stake).toBe(100);
      expect(r.payout).toBe(r.outcome.win ? 247 : 0);
      expect(r.outcome.win).toBe(r.outcome.roll >= 6_000);
      balance += r.payout - 100;
      expect(r.balance).toBe(balance);
      results.push(r);
    }
    const revealed = (await c.post('/api/fair/rotate')).json<FairState>().revealed[0]!;
    for (const r of results)
      expect(
        playDice(
          diceBetSchema.parse(bet),
          fairDraws(revealed.serverSeed, revealed.clientSeed, r.fair!.nonce),
        ).outcome,
      ).toEqual(r.outcome);
    for (const chance of [99, 9_801, 50.5]) {
      const bad = await c.post('/api/games/dice/play', {
        requestId: rid(),
        bet: { amount: 10, chance },
      });
      expect(bad.statusCode).toBe(400);
    }
    const max = await c.post('/api/games/dice/play', {
      requestId: rid(),
      bet: { amount: 10_001, chance: 5_000 },
    });
    expect(max.json()).toMatchObject({ code: 'max_bet' });
    expect((await auditLedger(pool)).ok).toBe(true);
  });

  it('roue : gain recalculable sur chaque niveau de risque', async () => {
    const { c } = await client();
    let balance = STARTING_CHIPS;
    const results: { r: PlayResponse<WheelOutcome>; bet: unknown }[] = [];
    for (const risk of ['low', 'medium', 'high'] as const)
      for (let i = 0; i < 6; i++) {
        const bet = { amount: 30, risk };
        const r = (await c.post('/api/games/wheel/play', { requestId: rid(), bet })).json<
          PlayResponse<WheelOutcome>
        >();
        expect(r.outcome.multiplier).toBe(WHEELS[risk][r.outcome.index]);
        expect(r.payout).toBe(Math.floor((30 * r.outcome.multiplier) / 10));
        balance += r.payout - 30;
        expect(r.balance).toBe(balance);
        results.push({ r, bet });
      }
    const revealed = (await c.post('/api/fair/rotate')).json<FairState>().revealed[0]!;
    for (const { r, bet } of results)
      expect(
        playWheel(
          wheelBetSchema.parse(bet),
          fairDraws(revealed.serverSeed, revealed.clientSeed, r.fair!.nonce),
        ),
      ).toEqual({ outcome: r.outcome, payout: r.payout });
    const bad = await c.post('/api/games/wheel/play', {
      requestId: rid(),
      bet: { amount: 10, risk: 'extreme' },
    });
    expect(bad.statusCode).toBe(400);
    expect((await auditLedger(pool)).ok).toBe(true);
  });

  it('plinko : rangées et risques, gain recalculable', async () => {
    const { c } = await client();
    let balance = STARTING_CHIPS;
    const results: {
      r: PlayResponse<PlinkoOutcome>;
      bet: { amount: number; rows: number; risk: 'low' | 'medium' | 'high' };
    }[] = [];
    for (const risk of ['low', 'medium', 'high'] as const)
      for (const rows of [8, 12, 16]) {
        const bet = { amount: 50, rows, risk };
        const r = (await c.post('/api/games/plinko/play', { requestId: rid(), bet })).json<
          PlayResponse<PlinkoOutcome>
        >();
        expect(r.outcome.path).toHaveLength(rows);
        expect(r.outcome.multiplier).toBe(PLINKO_TABLES[risk][rows]![r.outcome.slot]);
        expect(r.payout).toBe(Math.floor((50 * r.outcome.multiplier) / 100));
        balance += r.payout - 50;
        expect(r.balance).toBe(balance);
        results.push({ r, bet });
      }
    const revealed = (await c.post('/api/fair/rotate')).json<FairState>().revealed[0]!;
    for (const { r, bet } of results)
      expect(
        playPlinko(bet, fairDraws(revealed.serverSeed, revealed.clientSeed, r.fair!.nonce)),
      ).toEqual({ outcome: r.outcome, payout: r.payout });
    for (const bet of [
      { amount: 10, rows: 7, risk: 'low' },
      { amount: 10, rows: 17, risk: 'low' },
      { amount: 5_001, rows: 8, risk: 'low' },
    ]) {
      const bad = await c.post('/api/games/plinko/play', { requestId: rid(), bet });
      expect(bad.statusCode).toBe(400);
    }
    expect((await auditLedger(pool)).ok).toBe(true);
  });
});
