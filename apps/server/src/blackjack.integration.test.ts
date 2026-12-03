import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type pg from 'pg';
import type { FastifyInstance } from 'fastify';
import {
  STARTING_CHIPS,
  basicStrategy,
  bjAct,
  bjDeal,
  bjPayout,
  fairDraws,
  type BjAction,
  type BjView,
  type FairState,
  type StepResponse,
} from '@casino/shared';
import { buildApp } from './app';
import { auditLedger } from './wallet/audit';
import { TestClient } from './test-http';
import { TEST_DB, freshDb, testEnv } from './test-helpers';

type Res = StepResponse<BjView>;
let seq = 0;
const rid = () => `bj-${Date.now()}-${++seq}`;

describe.skipIf(!TEST_DB)('blackjack (manche en plusieurs décisions)', () => {
  let pool: pg.Pool;
  let app: FastifyInstance;
  let n = 0;
  const client = async () => {
    const c = new TestClient(app, `198.21.0.${++n}`);
    const me = await c.guest();
    return { c, id: me.id };
  };
  const start = (c: TestClient, amount: number, extra: Record<string, unknown> = {}) =>
    c.post('/api/games/blackjack/play', { requestId: rid(), bet: { amount }, ...extra });
  const act = (c: TestClient, r: Res, action: BjAction, extra: Record<string, unknown> = {}) =>
    c.post('/api/games/blackjack/act', {
      roundId: r.roundId,
      step: r.view.steps,
      action,
      ...extra,
    });
  /** Joue la stratégie de base jusqu'à la fin ; renvoie les actions jouées. */
  const finish = async (c: TestClient, r: Res, extra: Record<string, unknown> = {}) => {
    const actions: BjAction[] = [];
    while (!r.done) {
      const h = r.view.hands[r.view.active]!;
      const a = basicStrategy(h.cards, r.view.dealer[0]!, r.view.legal);
      actions.push(a);
      const res = await act(c, r, a, extra);
      expect(res.statusCode, JSON.stringify(res.json())).toBe(200);
      r = res.json<Res>();
    }
    return { r, actions };
  };

  beforeAll(async () => {
    pool = await freshDb();
    app = await buildApp(testEnv(), { db: pool });
  });
  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  it('20 manches : solde exact, carte cachée jamais montrée, rejouables après révélation', async () => {
    const { c } = await client();
    let balance = STARTING_CHIPS;
    const played: { r: Res; actions: BjAction[] }[] = [];
    for (let i = 0; i < 20; i++) {
      const res = await start(c, 100);
      expect(res.statusCode).toBe(200);
      const first = res.json<Res>();
      expect(first.stake).toBe(100);
      if (!first.done) {
        expect(first.view.dealer[1]).toBeNull();
        expect(JSON.stringify(first)).not.toContain('shoe');
      }
      const { r, actions } = await finish(c, first);
      expect(r.done).toBe(true);
      expect(r.view.dealer.every((x) => x !== null)).toBe(true);
      balance += r.payout! - r.stake;
      expect(r.balance).toBe(balance);
      played.push({ r, actions });
    }
    const revealed = (await c.post('/api/fair/rotate')).json<FairState>().revealed[0]!;
    for (const { r, actions } of played) {
      const s = bjDeal(
        { amount: 100 },
        fairDraws(revealed.serverSeed, revealed.clientSeed, r.fair!.nonce),
      );
      for (const a of actions) bjAct(s, a);
      expect(bjPayout(s)).toBe(r.payout);
      expect(s.dealer).toEqual(r.view.dealer);
    }
    const plays = await pool.query<{ n: number }>('SELECT count(*)::int AS n FROM plays');
    expect(plays.rows[0]!.n).toBe(20);
    expect((await auditLedger(pool)).ok).toBe(true);
  });

  it('une manche à la fois, reprise après rechargement, décision rejouée appliquée une fois', async () => {
    const { c } = await client();
    // On cherche une manche qui ne se termine pas d'emblée.
    let r = (await start(c, 50)).json<Res>();
    while (r.done) r = (await start(c, 50)).json<Res>();
    expect((await start(c, 50)).json()).toMatchObject({ code: 'round_in_progress' });
    const cur = (await c.get('/api/games/blackjack')).json<{ current: Res }>().current;
    expect(cur).toMatchObject({ roundId: r.roundId, done: false, stake: 50 });
    if (r.view.phase === 'insurance') r = (await act(c, r, 'no-insure')).json<Res>();
    if (!r.done) {
      const [a, b] = await Promise.all([act(c, r, 'stand'), act(c, r, 'stand')]);
      expect([a.statusCode, b.statusCode]).toEqual([200, 200]);
      expect([a.json<Res>().replayed, b.json<Res>().replayed].filter(Boolean)).toHaveLength(1);
      r = a.json<Res>().replayed ? b.json<Res>() : a.json<Res>();
    }
    // Le même pas déjà joué : renvoie l'état, ne rejoue rien.
    const again = await c.post('/api/games/blackjack/act', {
      roundId: r.roundId,
      step: 0,
      action: 'hit',
    });
    expect(again.json()).toMatchObject({ replayed: true, roundId: r.roundId });
    const ahead = await c.post('/api/games/blackjack/act', {
      roundId: r.roundId,
      step: 99,
      action: 'hit',
    });
    expect(ahead.statusCode).toBe(200); // manche finie : état final
    expect((await c.get('/api/games/blackjack')).json()).toMatchObject({ current: null });
    expect((await auditLedger(pool)).ok).toBe(true);
  });

  it('doubler et séparer débitent la mise ; action impossible refusée ; manche d’un autre refusée', async () => {
    const { c, id } = await client();
    let doubled = false;
    for (let i = 0; i < 200 && !doubled; i++) {
      let r = (await start(c, 20)).json<Res>();
      if (r.done) continue;
      if (r.view.phase === 'insurance') r = (await act(c, r, 'no-insure')).json<Res>();
      if (r.done) continue;
      expect((await act(c, r, 'insure')).json()).toMatchObject({ code: 'illegal_action' });
      const before = await app.casino.wallet.balance(id);
      const d = (await act(c, r, 'double')).json<Res>();
      expect(d.stake).toBe(40);
      expect(d.view.hands[0]!.doubled).toBe(true);
      expect(d.done).toBe(true);
      expect(d.balance).toBe(before - 20 + d.payout!);
      doubled = true;
    }
    expect(doubled).toBe(true);
    // Séparer : on joue jusqu'à tomber sur une paire.
    let split = false;
    for (let i = 0; i < 400 && !split; i++) {
      let r = (await start(c, 20)).json<Res>();
      if (r.view.phase === 'insurance') r = (await act(c, r, 'no-insure')).json<Res>();
      if (!r.done && r.view.legal.includes('split')) {
        r = (await act(c, r, 'split')).json<Res>();
        expect(r.stake).toBe(40);
        expect(r.view.hands).toHaveLength(2);
        split = true;
      }
      if (!r.done) await finish(c, r);
    }
    expect(split).toBe(true);
    const other = await client();
    let r = (await start(other.c, 20)).json<Res>();
    while (r.done) r = (await start(other.c, 20)).json<Res>();
    expect((await act(c, r, 'stand')).statusCode).toBe(404);
    await finish(other.c, r);
    expect((await auditLedger(pool)).ok).toBe(true);
  });

  it('pause : finir sa main reste possible, remiser non', async () => {
    const { c } = await client();
    let r = (await start(c, 20)).json<Res>();
    while (r.done || r.view.phase === 'insurance' || !r.view.legal.includes('double')) {
      if (!r.done) await finish(c, r);
      r = (await start(c, 20)).json<Res>();
    }
    await c.post('/api/me/pause', { kind: '24h' });
    expect((await act(c, r, 'double')).json()).toMatchObject({ code: 'paused' });
    expect((await act(c, r, 'stand')).json<Res>().done).toBe(true);
    expect((await start(c, 20)).statusCode).toBe(403);
  });

  it('manche abandonnée : gardée au redémarrage, terminée (on reste) après 30 minutes', async () => {
    const { c, id } = await client();
    let r = (await start(c, 30)).json<Res>();
    while (r.done) r = (await start(c, 30)).json<Res>();
    await app.casino.wallet.recoverOpenRounds(0);
    expect((await c.get('/api/games/blackjack')).json<{ current: Res }>().current.roundId).toBe(
      r.roundId,
    );
    await pool.query(`UPDATE rounds SET updated_at = now() - interval '31 minutes' WHERE id = $1`, [
      r.roundId,
    ]);
    expect(await app.casino.wallet.recoverOpenRounds(0)).toMatchObject({ settled: 1 });
    const row = await pool.query<{ status: string; payout: number }>(
      'SELECT status, payout FROM rounds WHERE id = $1',
      [r.roundId],
    );
    expect(row.rows[0]!.status).toBe('settled');
    const play = await pool.query<{ payout: number }>(
      'SELECT payout FROM plays WHERE round_id = $1',
      [r.roundId],
    );
    expect(play.rows[0]!.payout).toBe(row.rows[0]!.payout);
    expect(await app.casino.wallet.balance(id)).toBe(
      (await c.get('/api/me')).json<{ wallet: { balance: number } }>().wallet.balance,
    );
    expect((await auditLedger(pool)).ok).toBe(true);
  });

  it('entraînement : 5 manches, sans jetons, une à la fois', async () => {
    const { c, id } = await client();
    for (let i = 4; i >= 0; i--) {
      let r = (await start(c, 100, { training: true })).json<Res>();
      expect(r).toMatchObject({ roundId: null, fair: null, trainingLeft: i });
      if (!r.done) {
        expect((await start(c, 100, { training: true })).json()).toMatchObject({
          code: 'round_in_progress',
        });
        expect(
          (await c.get('/api/games/blackjack')).json<{ current: Res }>().current,
        ).toMatchObject({ roundId: null });
        r = (await finish(c, r, { training: true })).r;
      }
      expect(r.done).toBe(true);
      expect(r.balance).toBe(STARTING_CHIPS);
    }
    expect((await start(c, 100, { training: true })).json()).toMatchObject({
      code: 'training_done',
    });
    expect(await app.casino.wallet.balance(id)).toBe(STARTING_CHIPS);
    const plays = await pool.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM plays WHERE user_id = $1',
      [id],
    );
    expect(plays.rows[0]!.n).toBe(0);
    expect(
      (
        await c.post('/api/games/blackjack/act', {
          roundId: null,
          step: 0,
          action: 'hit',
          training: true,
        })
      ).statusCode,
    ).toBe(404);
  });

  it('mises refusées : impaire, au-delà du maximum', async () => {
    const { c } = await client();
    expect((await start(c, 25)).statusCode).toBe(400);
    expect((await start(c, 5_002)).json()).toMatchObject({ code: 'max_bet' });
    expect(
      (await c.post('/api/games/blackjack/act', { roundId: null, step: 0, action: 'hit' })).json(),
    ).toMatchObject({ code: 'no_round' });
  });
});
