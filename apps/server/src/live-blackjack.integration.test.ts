import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type pg from 'pg';
import type { FastifyInstance } from 'fastify';
import type { AddressInfo } from 'node:net';
import { io as ioClient, type Socket } from 'socket.io-client';
import {
  BJ_DECKS,
  BLACKJACK_LIVE,
  LIVE_SOCKET_PATH,
  STARTING_CHIPS,
  hashSeed,
  roundDraws,
  shuffledShoe,
  type LiveBjMine,
  type LiveBlackjackView,
} from '@casino/shared';
import { buildApp } from './app';
import { LiveBlackjack } from './live/blackjack';
import { auditLedger } from './wallet/audit';
import { TestClient, fakeProfiles, glscSid } from './test-http';
import { TEST_DB, freshDb, testEnv } from './test-helpers';

const PIDS = Array.from({ length: 60 }, (_, i) => (i + 1).toString(16).padStart(16, 'b'));
const NAMES = Object.fromEntries(PIDS.map((p, i) => [p, `Bj${i + 1}`]));
let seq = 0;
const rid = () => `bjl-${Date.now()}-${++seq}`;

type Player = { c: TestClient; id: string; name: string };

describe.skipIf(!TEST_DB)('blackjack en direct', () => {
  let pool: pg.Pool;
  let app: FastifyInstance;
  let table: LiveBlackjack;
  let url: string;
  let now = Date.now();
  let n = 0;
  let p = 0;
  const profile = async (): Promise<Player> => {
    const c = new TestClient(app, `198.25.0.${++n}`);
    const pid = PIDS[p++]!;
    c.cookies.set('glsc_sid', glscSid(pid));
    const me = (await c.get('/api/me')).json<{ user: { id: string } }>();
    await c.post('/api/me/adult', { adult: true });
    return { c, id: me.user.id, name: NAMES[pid]! };
  };
  const view = () => table.view();
  const sit = (c: TestClient, seat: number, amount: number, extra: Record<string, unknown> = {}) =>
    c.post(`/api/live/${BLACKJACK_LIVE}/sit`, {
      requestId: rid(),
      round: view().round,
      seat,
      amount,
      ...extra,
    });
  const act = (c: TestClient, seat: number, action: string, step?: number) =>
    c.post(`/api/live/${BLACKJACK_LIVE}/act`, {
      round: view().round,
      seat,
      step: step ?? view().seats[seat]!.steps,
      action,
    });
  /** Fin des mises : la donne. */
  const deal = async () => {
    now = view().endsAt;
    await table.tick();
  };
  /** Chaque place joue `choose` jusqu'à la fin, puis la table passe à la manche suivante. */
  const playOut = async (players: Map<number, Player>, choose = (_legal: string[]) => 'stand') => {
    for (let guard = 0; view().phase === 'playing' && guard < 100; guard++) {
      const v = view();
      const seat = v.turn!;
      const res = await act(players.get(seat)!.c, seat, choose(v.legal));
      expect(res.statusCode).toBe(200);
    }
    expect(view().phase).toBe('done');
  };
  const next = async () => {
    now = view().endsAt;
    await table.tick();
    expect(view().phase).toBe('betting');
  };

  beforeAll(async () => {
    pool = await freshDb();
    app = await buildApp(testEnv({ PROFILES_URL: 'http://profiles:3301' }), {
      db: pool,
      fetchImpl: fakeProfiles(NAMES),
    });
    table = app.casino.blackjack;
    table.clock = () => now;
    await table.start();
    await app.listen({ port: 0, host: '127.0.0.1' });
    url = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  it('places réservées aux profils ; table vide : les mises restent ouvertes', async () => {
    const anon = new TestClient(app, '198.25.2.1');
    expect((await sit(anon, 0, 10)).statusCode).toBe(401);
    const g = new TestClient(app, '198.25.2.2');
    await g.guest();
    expect((await sit(g, 0, 10)).json()).toMatchObject({ code: 'profile_only' });
    const round = view().round;
    await deal();
    expect(view()).toMatchObject({ phase: 'betting', round });
    expect(view().endsAt).toBeGreaterThan(now);
  });

  it('une manche à deux : donne vérifiable, tours, règlement, soldes', async () => {
    const a = await profile();
    const b = await profile();
    const round = view().round;
    const hash = view().serverHash;
    const ra = (await sit(a.c, 0, 100)).json<{ mine: LiveBjMine; balance: number }>();
    expect(ra).toMatchObject({
      mine: { round, seat: 0, training: false },
      balance: STARTING_CHIPS - 100,
    });
    await sit(b.c, 3, 50);
    expect((await sit(b.c, 1, 50)).json()).toMatchObject({ code: 'already_seated' });
    const c = await profile();
    expect((await sit(c.c, 0, 50)).json()).toMatchObject({ code: 'seat_taken' });
    expect((await sit(c.c, 1, 7)).statusCode).toBe(400); // mise impaire
    expect((await sit(c.c, 1, 5_002)).json()).toMatchObject({ code: 'max_bet' });
    expect(view().seats.map((s) => s?.bet ?? null)).toEqual([100, null, null, 50, null]);

    await deal();
    const v = view();
    if (v.phase === 'playing') {
      // Carte cachée masquée ; la place qui joue et ses décisions sont publiques.
      expect(v.dealer[1]).toBeNull();
      expect(v.legal.length).toBeGreaterThan(0);
      expect((await act(b.c, 0, 'stand')).json()).toMatchObject({ code: 'not_your_seat' });
      await playOut(
        new Map([
          [0, a],
          [3, b],
        ]),
      );
    }
    const done = view();
    expect(done.phase).toBe('done');
    expect(done.dealer.every(Boolean)).toBe(true);
    // Le sabot se recalcule avec la graine révélée, dans l'ordre de distribution.
    expect(done.previous!.round).toBe(round);
    expect(hashSeed(done.previous!.serverSeed)).toBe(hash);
    const shoe = shuffledShoe(
      roundDraws(done.previous!.serverSeed, BLACKJACK_LIVE, round),
      BJ_DECKS,
    );
    expect(done.seats[0]!.hands[0]!.cards.slice(0, 2)).toEqual([shoe[0], shoe[3]]);
    expect(done.seats[3]!.hands[0]!.cards.slice(0, 2)).toEqual([shoe[1], shoe[4]]);
    expect(done.dealer.slice(0, 2)).toEqual([shoe[2], shoe[5]]);
    for (const [pl, seat] of [
      [a, 0],
      [b, 3],
    ] as const) {
      const s = done.seats[seat]!;
      const payout = s.hands.reduce((t, h) => t + h.payout!, 0);
      expect(await app.casino.wallet.balance(pl.id)).toBe(STARTING_CHIPS - s.bet + payout);
    }
    expect((await act(a.c, 0, 'hit')).statusCode).toBe(409);
    await next();
    expect(view().round).toBeGreaterThan(round);
    expect((await auditLedger(pool)).ok).toBe(true);
  });

  it('temps écoulé : la main reste et le tour passe ; décision rejouée sans effet', async () => {
    const a = await profile();
    const b = await profile();
    for (;;) {
      await sit(a.c, 1, 10);
      await sit(b.c, 2, 10);
      await deal();
      if (view().phase === 'playing' && view().turn === 1) break;
      if (view().phase === 'playing')
        await playOut(
          new Map([
            [1, a],
            [2, b],
          ]),
        );
      await next();
    }
    // Place 1 tire une carte, la requête est renvoyée : une seule carte tirée.
    const cards = view().seats[1]!.hands[0]!.cards.length;
    const r1 = await act(a.c, 1, 'hit', 0);
    expect(r1.statusCode).toBe(200);
    const r2 = await act(a.c, 1, 'hit', 0);
    expect(r2.statusCode).toBe(200);
    const after = view().seats[1]!;
    expect(after.hands[0]!.cards.length).toBe(cards + 1);
    expect((await act(a.c, 1, 'hit', 5)).json()).toMatchObject({ code: 'illegal_action' });
    if (view().turn === 1) {
      now = view().endsAt;
      await table.tick();
      expect(view().seats[1]!.done).toBe(true);
    }
    if (view().phase === 'playing')
      await playOut(
        new Map([
          [1, a],
          [2, b],
        ]),
      );
    await next();
    expect((await auditLedger(pool)).ok).toBe(true);
  });

  it('doubler sans les jetons nécessaires : refusé, rien ne change', async () => {
    for (;;) {
      const a = await profile();
      await sit(a.c, 4, 5_000); // tout le solde
      await deal();
      if (view().phase === 'playing' && view().legal.includes('double')) {
        const res = await act(a.c, 4, 'double');
        expect(res.json()).toMatchObject({ code: 'insufficient_funds' });
        expect(view().seats[4]!.hands[0]!.cards).toHaveLength(2);
        await playOut(new Map([[4, a]]));
        await next();
        break;
      }
      if (view().phase === 'playing') await playOut(new Map([[4, a]]));
      await next();
    }
    expect((await auditLedger(pool)).ok).toBe(true);
  });

  it('doubler et séparer : mises supplémentaires prélevées puis réglées', async () => {
    let checked = 0;
    for (let i = 0; i < 40 && checked < 3; i++) {
      const a = await profile();
      await sit(a.c, 0, 100);
      await deal();
      while (view().phase === 'playing') {
        const legal = view().legal;
        const action = legal.includes('split')
          ? 'split'
          : legal.includes('double')
            ? 'double'
            : 'stand';
        expect((await act(a.c, 0, action)).statusCode).toBe(200);
      }
      const s = view().seats[0]!;
      if (s.bet > 100) checked++;
      const payout = s.hands.reduce((t, h) => t + h.payout!, 0);
      expect(await app.casino.wallet.balance(a.id)).toBe(STARTING_CHIPS - s.bet + payout);
      await next();
    }
    expect(checked).toBeGreaterThan(0);
    expect((await auditLedger(pool)).ok).toBe(true);
  });

  it('entraînement : une place sans jetons ; requête de mise rejouée sans double débit', async () => {
    const a = await profile();
    const t = await sit(a.c, 2, 200, { training: true });
    expect(t.json()).toMatchObject({ trainingLeft: 4, mine: { seat: 2, training: true } });
    const b = await profile();
    const body = { requestId: rid(), round: view().round, seat: 0, amount: 40 };
    const first = await b.c.post(`/api/live/${BLACKJACK_LIVE}/sit`, body);
    const again = await b.c.post(`/api/live/${BLACKJACK_LIVE}/sit`, body);
    expect(again.json()).toEqual(first.json());
    expect(await app.casino.wallet.balance(b.id)).toBe(STARTING_CHIPS - 40);
    await deal();
    if (view().phase === 'playing')
      await playOut(
        new Map([
          [2, a],
          [0, b],
        ]),
      );
    expect(await app.casino.wallet.balance(a.id)).toBe(STARTING_CHIPS);
    await next();
  });

  it('redémarrage en pleine manche : mises remboursées (doubles compris), manche annulée', async () => {
    const a = await profile();
    let before: number;
    for (;;) {
      before = await app.casino.wallet.balance(a.id);
      await sit(a.c, 0, 100);
      await deal();
      if (view().phase === 'playing') break;
      await next();
    }
    const round = view().round;
    await app.casino.wallet.recoverOpenRounds(0);
    expect(await app.casino.wallet.balance(a.id)).toBe(before);
    const fresh = new LiveBlackjack(
      pool,
      app.casino.users,
      app.casino.wallet,
      app.casino.fair,
      app.casino.games,
    );
    await fresh.start();
    expect(fresh.view().round).toBeGreaterThan(round);
    expect((await a.c.get(`/api/fair/rounds/${round}`)).json()).toMatchObject({ voided: true });
    // La table d'origine (abandonnée) n'a plus rien à régler.
    await playOut(new Map([[0, a]]));
    await next();
    expect((await auditLedger(pool)).ok).toBe(true);
  });

  it('temps réel : état de la table et règlement personnel', async () => {
    const a = await profile();
    const cookie = [...a.c.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    const s: Socket = ioClient(url, {
      path: LIVE_SOCKET_PATH,
      transports: ['websocket'],
      extraHeaders: { cookie },
      reconnection: false,
    });
    await new Promise<void>((r) => s.once('connect', () => r()));
    try {
      const joined = (await s.timeout(5_000).emitWithAck('join', BLACKJACK_LIVE)) as {
        view: LiveBlackjackView;
      };
      expect(joined.view.table).toBe(BLACKJACK_LIVE);
      const state = new Promise<LiveBlackjackView>((r) => s.once('blackjack:state', r));
      await sit(a.c, 1, 20);
      expect((await state).seats[1]).toMatchObject({ name: a.name, bet: 20 });
      const settled = new Promise<{ round: number; payout: number; balance: number }>((r) =>
        s.once('blackjack:settled', r),
      );
      await deal();
      if (view().phase === 'playing') await playOut(new Map([[1, a]]));
      const got = await settled;
      expect(got.balance).toBe(await app.casino.wallet.balance(a.id));
      await next();
    } finally {
      s.close();
    }
  });
});
