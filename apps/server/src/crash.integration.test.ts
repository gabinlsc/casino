import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type pg from 'pg';
import type { FastifyInstance } from 'fastify';
import {
  STARTING_CHIPS,
  crashMultiplierAt,
  crashPoint,
  crashTimeOf,
  fairDraws,
  type CrashView,
  type FairState,
  type StepResponse,
} from '@casino/shared';
import { buildApp } from './app';
import { auditLedger } from './wallet/audit';
import { TestClient } from './test-http';
import { TEST_DB, freshDb, testEnv } from './test-helpers';

type Res = StepResponse<CrashView>;
let seq = 0;
const rid = () => `cr-${Date.now()}-${++seq}`;

describe.skipIf(!TEST_DB)('crash', () => {
  let pool: pg.Pool;
  let app: FastifyInstance;
  let n = 0;
  const client = async () => {
    const c = new TestClient(app, `198.23.0.${++n}`);
    const me = await c.guest();
    return { c, id: me.id };
  };
  const start = (
    c: TestClient,
    bet: Record<string, unknown>,
    extra: Record<string, unknown> = {},
  ) => c.post('/api/games/crash/play', { requestId: rid(), bet, ...extra });
  const act = (c: TestClient, r: Res, cashout: boolean, extra: Record<string, unknown> = {}) =>
    c.post('/api/games/crash/act', { roundId: r.roundId, step: 0, action: { cashout }, ...extra });
  /** Point de crash secret (lu en base, pour piloter le test) et recul du départ de la courbe. */
  const secret = async (roundId: number) =>
    (
      await pool.query<{ c: number }>(
        `SELECT (state->'game'->>'crash')::int AS c FROM rounds WHERE id = $1`,
        [roundId],
      )
    ).rows[0]!.c;
  const rewind = (roundId: number, ms: number) =>
    pool.query(
      `UPDATE rounds SET state = jsonb_set(state, '{game,startedAt}',
         to_jsonb((state->'game'->>'startedAt')::bigint - $2)) WHERE id = $1`,
      [roundId, ms],
    );

  beforeAll(async () => {
    pool = await freshDb();
    app = await buildApp(testEnv(), { db: pool });
  });
  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  it('le point de crash reste secret pendant la partie', async () => {
    const { c } = await client();
    const r = (await start(c, { amount: 10 })).json<Res>();
    expect(r).toMatchObject({ done: false, payout: null, stake: 10 });
    expect(r.view.crash).toBeNull();
    expect(JSON.stringify(r)).not.toMatch(/startedAt|"crash":\d/);
    expect((await start(c, { amount: 10 })).json()).toMatchObject({ code: 'round_in_progress' });
    const cur = (await c.get('/api/games/crash')).json<{ current: Res }>().current;
    expect(cur.roundId).toBe(r.roundId);
    expect(cur.view.crash).toBeNull();
    await rewind(r.roundId!, 10 ** 8);
    expect((await act(c, r, false)).json<Res>().done).toBe(true);
  });

  it('encaisser : gagné au multiplicateur du serveur si le crash n’est pas passé, sinon perdu', async () => {
    const { c } = await client();
    let balance = STARTING_CHIPS;
    let wins = 0;
    let losses = 0;
    for (let i = 0; i < 12; i++) {
      const r = (await start(c, { amount: 100 })).json<Res>();
      const crash = await secret(r.roundId!);
      // Une fois sur deux, on encaisse 2 s avant le crash (marge pour une machine lente) ; sinon juste après.
      const before = i % 2 === 0 && crash >= 130;
      const at = before ? crashTimeOf(crash) - 2_000 : crashTimeOf(crash + 2) + 5;
      const target = crashMultiplierAt(at);
      await rewind(r.roundId!, at);
      const res = await act(c, r, true);
      const d = res.json<Res>();
      expect(d.done).toBe(true);
      expect(d.view.crash).toBe(Math.max(100, crash));
      if (before) {
        // Le multiplicateur du serveur est celui de l'instant de la requête : ≥ la cible, ≤ le crash.
        expect(d.view.cashout).toBeGreaterThanOrEqual(target);
        expect(d.view.cashout).toBeLessThanOrEqual(crash);
        expect(d.payout).toBe(Math.floor(d.view.cashout!));
        wins++;
      } else {
        expect(d.view.cashout).toBeNull();
        expect(d.payout).toBe(0);
        losses++;
      }
      balance += d.payout! - 100;
      expect(d.balance).toBe(balance);
    }
    expect(wins).toBeGreaterThan(0);
    expect(losses).toBeGreaterThan(0);
    expect((await auditLedger(pool)).ok).toBe(true);
  });

  it('cible automatique et attente : la requête patiente jusqu’à la fin, puis le point de crash se vérifie', async () => {
    const { c } = await client();
    const done: Res[] = [];
    for (let i = 0; i < 8; i++) {
      const r = (await start(c, { amount: 50, auto: 105 })).json<Res>();
      const t0 = Date.now();
      const d = (await act(c, r, false)).json<Res>();
      expect(d.done).toBe(true);
      const crash = d.view.crash!;
      if (crash >= 105) {
        expect(d.view.cashout).toBe(105);
        expect(d.payout).toBe(52); // 52,5 arrondi
        // La fin (×1,05) n’arrive qu’après ~0,5 s : la requête a attendu.
        expect(Date.now() - t0).toBeGreaterThanOrEqual(crashTimeOf(105) - 100);
      } else expect(d.payout).toBe(0);
      // Une seconde requête « attendre » est un rejeu : rien ne change.
      expect((await act(c, r, false)).json<Res>()).toMatchObject({
        replayed: true,
        payout: d.payout,
      });
      done.push(d);
    }
    const revealed = (await c.post('/api/fair/rotate')).json<FairState>().revealed[0]!;
    for (const d of done) {
      const p = crashPoint(fairDraws(revealed.serverSeed, revealed.clientSeed, d.fair!.nonce));
      expect(Math.max(100, p)).toBe(d.view.crash);
    }
    expect((await auditLedger(pool)).ok).toBe(true);
  }, 60_000);

  it('trop tôt, ou attendre alors que la courbe monte : refusé sans rien changer', async () => {
    const { c } = await client();
    for (;;) {
      const r = (await start(c, { amount: 10 })).json<Res>();
      const crash = await secret(r.roundId!);
      if (crash < 200) {
        await rewind(r.roundId!, 10 ** 8);
        await act(c, r, false);
        continue;
      }
      expect((await act(c, r, true)).json()).toMatchObject({ code: 'illegal_action' });
      // Attendre la fin à 300 ms du crash : la requête patiente, puis la partie est perdue.
      await rewind(r.roundId!, crashTimeOf(crash + 1) - 300);
      const t0 = Date.now();
      const d = (await act(c, r, false)).json<Res>();
      expect(Date.now() - t0).toBeGreaterThanOrEqual(250);
      expect(Date.now() - t0).toBeLessThan(5_000);
      expect(d.done).toBe(true);
      expect(d.view.cashout).toBeNull();
      break;
    }
  }, 60_000);

  it('partie abandonnée 30 minutes : terminée (cible automatique comprise)', async () => {
    const { c } = await client();
    const r = (await start(c, { amount: 20, auto: 101 })).json<Res>();
    const crash = await secret(r.roundId!);
    await pool.query(`UPDATE rounds SET updated_at = now() - interval '31 minutes' WHERE id = $1`, [
      r.roundId,
    ]);
    expect(await app.casino.wallet.recoverOpenRounds(0)).toMatchObject({ settled: 1 });
    const { rows } = await pool.query<{ payout: string }>(
      'SELECT payout FROM rounds WHERE id = $1',
      [r.roundId],
    );
    expect(Number(rows[0]!.payout)).toBe(crash >= 101 ? 20 : 0);
    expect((await auditLedger(pool)).ok).toBe(true);
  });

  it('entraînement : sans jetons', async () => {
    const { c, id } = await client();
    const r = (await start(c, { amount: 100, auto: 101 }, { training: true })).json<Res>();
    expect(r).toMatchObject({ roundId: null, trainingLeft: 4 });
    const d = (await act(c, r, false, { training: true })).json<Res>();
    expect(d.done).toBe(true);
    expect(await app.casino.wallet.balance(id)).toBe(STARTING_CHIPS);
  });
});
