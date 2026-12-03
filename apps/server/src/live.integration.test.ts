import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type pg from 'pg';
import type { FastifyInstance } from 'fastify';
import type { AddressInfo } from 'node:net';
import { io as ioClient, type Socket } from 'socket.io-client';
import {
  LIVE_SOCKET_PATH,
  ROULETTE_LIVE,
  ROULETTE_LIVE_BET_MS,
  ROULETTE_LIVE_RESULT_MS,
  ROULETTE_LIVE_SPIN_MS,
  STARTING_CHIPS,
  hashSeed,
  roulettePayout,
  rouletteBetKey,
  roundDraws,
  spinRoulette,
  type ChatMessage,
  type LiveRouletteMine,
  type LiveRouletteView,
  type RouletteBet,
} from '@casino/shared';
import { buildApp } from './app';
import { LiveRoulette } from './live/roulette';
import { auditLedger } from './wallet/audit';
import { TestClient, fakeProfiles, glscSid } from './test-http';
import { TEST_DB, freshDb, testEnv } from './test-helpers';

const PIDS = Array.from({ length: 12 }, (_, i) => (i + 1).toString(16).padStart(16, 'a'));
const NAMES = Object.fromEntries(PIDS.map((p, i) => [p, `Joueur${i + 1}`]));
let seq = 0;
const rid = () => `live-${Date.now()}-${++seq}`;
const RED = rouletteBetKey([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36])!;
const straight = (n: number, amount: number): RouletteBet => ({
  bets: [{ key: rouletteBetKey([n])!, amount }],
});

type BetRes = { mine: LiveRouletteMine; balance: number; trainingLeft?: number };

describe.skipIf(!TEST_DB)('roulette en direct', () => {
  let pool: pg.Pool;
  let app: FastifyInstance;
  let table: LiveRoulette;
  let url: string;
  /** Horloge de la table, avancée par le test. */
  let now = Date.now();
  let n = 0;
  let p = 0;
  const profile = async () => {
    const c = new TestClient(app, `198.24.0.${++n}`);
    const pid = PIDS[p++]!;
    c.cookies.set('glsc_sid', glscSid(pid));
    const me = (await c.get('/api/me')).json<{ user: { id: string } }>();
    await c.post('/api/me/adult', { adult: true });
    return { c, id: me.user.id, name: NAMES[pid]! };
  };
  const guest = async () => {
    const c = new TestClient(app, `198.24.1.${++n}`);
    const me = await c.guest();
    return { c, id: me.id };
  };
  const view = () => table.view();
  const bet = (c: TestClient, b: RouletteBet, extra: Record<string, unknown> = {}) =>
    c.post(`/api/live/${ROULETTE_LIVE}/bet`, {
      requestId: rid(),
      round: view().round,
      bet: b,
      ...extra,
    });
  /** Fait avancer la table jusqu'au tirage (fin des mises) puis jusqu'à la manche suivante. */
  const spin = async () => {
    now = view().endsAt;
    await table.tick();
    expect(view().phase).toBe('spinning');
    return view();
  };
  const next = async () => {
    now = view().endsAt;
    await table.tick();
    expect(view().phase).toBe('betting');
  };
  const socket = (c?: TestClient, origin?: string): Promise<Socket> => {
    const cookie = c ? [...c.cookies].map(([k, v]) => `${k}=${v}`).join('; ') : '';
    const s = ioClient(url, {
      path: LIVE_SOCKET_PATH,
      transports: ['websocket'],
      extraHeaders: { ...(cookie ? { cookie } : {}), ...(origin ? { origin } : {}) },
      reconnection: false,
    });
    return new Promise((resolve, reject) => {
      s.once('connect', () => resolve(s));
      s.once('connect_error', reject);
    });
  };
  const ask = <T>(s: Socket, event: string, payload: unknown) =>
    s.timeout(5_000).emitWithAck(event, payload) as Promise<T>;
  const once = <T>(s: Socket, event: string) =>
    new Promise<T>((resolve) => s.once(event, (x: T) => resolve(x)));

  beforeAll(async () => {
    pool = await freshDb();
    app = await buildApp(testEnv({ PROFILES_URL: 'http://profiles:3301' }), {
      db: pool,
      fetchImpl: fakeProfiles(NAMES),
    });
    table = app.casino.roulette;
    table.clock = () => now;
    await table.start();
    await app.listen({ port: 0, host: '127.0.0.1' });
    url = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  it('les mises sont réservées aux profils glsc.fr', async () => {
    const anon = new TestClient(app, '198.24.2.1');
    expect((await bet(anon, straight(7, 10))).statusCode).toBe(401);
    const { c } = await guest();
    const r = await bet(c, straight(7, 10));
    expect(r.statusCode).toBe(403);
    expect(r.json()).toMatchObject({ code: 'profile_only' });
    // Tout le monde peut regarder.
    const v = (await anon.get(`/api/live/${ROULETTE_LIVE}`)).json<{ view: LiveRouletteView }>();
    expect(v.view).toMatchObject({ table: ROULETTE_LIVE, phase: 'betting', round: view().round });
    expect(v.view.serverHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('un tour complet : mises, tirage vérifiable, gains réglés, manche suivante', async () => {
    const a = await profile();
    const b = await profile();
    const v0 = view();
    const r1 = (await bet(a.c, { bets: [{ key: RED, amount: 100 }] })).json<BetRes>();
    expect(r1.balance).toBe(STARTING_CHIPS - 100);
    // Les mises s'additionnent dans la manche.
    const r2 = (await bet(a.c, straight(17, 50))).json<BetRes>();
    expect(r2.mine).toMatchObject({ round: v0.round, stake: 150, payout: null, training: false });
    expect(r2.balance).toBe(STARTING_CHIPS - 150);
    await bet(b.c, straight(0, 20));
    expect(view().players).toEqual([
      { name: a.name, total: 150 },
      { name: b.name, total: 20 },
    ]);

    const v = await spin();
    expect(v.round).toBe(v0.round);
    // Le numéro se recalcule avec la graine révélée, dont l'empreinte avait été publiée à l'ouverture.
    expect(v.previous?.round).toBe(v0.round);
    expect(hashSeed(v.previous!.serverSeed)).toBe(v0.serverHash);
    expect(spinRoulette(roundDraws(v.previous!.serverSeed, ROULETTE_LIVE, v0.round))).toBe(
      v.number,
    );
    expect(v.history[0]).toBe(v.number);
    // Plus aucune mise une fois la bille lancée.
    expect((await bet(a.c, straight(1, 10))).json()).toMatchObject({ code: 'betting_closed' });

    const pa = roulettePayout(
      { bets: [{ key: RED, amount: 100 }, ...straight(17, 50).bets] },
      v.number!,
    );
    const pb = roulettePayout(straight(0, 20), v.number!);
    expect((await table.mine(a.id))?.payout).toBe(pa);
    expect(await app.casino.wallet.balance(a.id)).toBe(STARTING_CHIPS - 150 + pa);
    expect(await app.casino.wallet.balance(b.id)).toBe(STARTING_CHIPS - 20 + pb);
    // Le tirage est publié sur la page de vérification.
    const fv = (await a.c.get(`/api/fair/rounds/${v0.round}`)).json<{ serverSeed: string }>();
    expect(fv.serverSeed).toBe(v.previous!.serverSeed);

    await next();
    expect(view().round).toBeGreaterThan(v0.round);
    expect(view().players).toEqual([]);
    expect(view().endsAt - view().serverNow).toBeLessThanOrEqual(ROULETTE_LIVE_BET_MS);
    expect((await auditLedger(pool)).ok).toBe(true);
  });

  it('mise maximale par tour, mauvaise manche, rejeu idempotent', async () => {
    const { c, id } = await profile();
    expect((await bet(c, straight(5, 3_000))).statusCode).toBe(200);
    // 3 000 + 7 001 > 10 000 : refusé avant même de regarder le solde.
    const over = await bet(c, straight(6, 7_001));
    expect(over.json()).toMatchObject({ code: 'max_bet' });
    expect((await bet(c, straight(6, 10), { round: view().round - 1 })).json()).toMatchObject({
      code: 'betting_closed',
    });
    const body = { requestId: rid(), round: view().round, bet: straight(8, 100) };
    const first = (await c.post(`/api/live/${ROULETTE_LIVE}/bet`, body)).json<BetRes>();
    const again = (await c.post(`/api/live/${ROULETTE_LIVE}/bet`, body)).json<BetRes>();
    expect(again.balance).toBe(first.balance);
    expect(again.mine.stake).toBe(3_100);
    expect(await app.casino.wallet.balance(id)).toBe(STARTING_CHIPS - 3_100);
    await spin();
    await next();
  });

  it('entraînement : une mise par tour, sans jetons, limitée à 5 tours', async () => {
    const { c, id } = await profile();
    for (let i = 0; i < 5; i++) {
      const r = (await bet(c, straight(9, 500), { training: true })).json<BetRes>();
      expect(r).toMatchObject({ trainingLeft: 4 - i, mine: { training: true, stake: 500 } });
      expect((await bet(c, straight(9, 10), { training: true })).json()).toMatchObject({
        code: 'training_placed',
      });
      expect((await bet(c, straight(9, 10))).json()).toMatchObject({ code: 'training_placed' });
      const v = await spin();
      expect((await table.mine(id))?.payout).toBe(roulettePayout(straight(9, 500), v.number!));
      await next();
    }
    expect((await bet(c, straight(9, 10), { training: true })).json()).toMatchObject({
      code: 'training_done',
    });
    expect(await app.casino.wallet.balance(id)).toBe(STARTING_CHIPS);
  });

  it('mises concurrentes au moment du tirage : chacune est réglée ou refusée, aucune ne reste ouverte', async () => {
    const players = await Promise.all(Array.from({ length: 4 }, () => profile()));
    const round = view().round;
    const bets = players.flatMap(({ c }) =>
      Array.from({ length: 5 }, (_, i) => bet(c, straight(i, 10))),
    );
    // Le tirage démarre au milieu des mises.
    now = view().endsAt;
    const results = await Promise.all([...bets, table.tick().then(() => null)]);
    const codes = results.filter((r) => r !== null).map((r) => r.statusCode);
    expect(codes.every((s) => s === 200 || s === 409)).toBe(true);
    const { rows } = await pool.query<{ status: string; n: string }>(
      `SELECT status, count(*) AS n FROM rounds WHERE game = $1 AND (state->>'commit')::bigint = $2
       GROUP BY status`,
      [ROULETTE_LIVE, round],
    );
    expect(rows.map((r) => r.status)).not.toContain('open');
    expect(Number(rows.find((r) => r.status === 'settled')?.n ?? 0)).toBe(
      codes.filter((s) => s === 200).length,
    );
    await next();
    expect((await auditLedger(pool)).ok).toBe(true);
  });

  it('redémarrage en pleine manche : mises remboursées, graine publiée, la table repart', async () => {
    const { c, id } = await profile();
    const round = view().round;
    await bet(c, straight(3, 300));
    expect(await app.casino.wallet.balance(id)).toBe(STARTING_CHIPS - 300);
    // Le processus « meurt » : au redémarrage, les manches ouvertes sont remboursées puis la table repart.
    await app.casino.wallet.recoverOpenRounds(0);
    expect(await app.casino.wallet.balance(id)).toBe(STARTING_CHIPS);
    const fresh = new LiveRoulette(
      pool,
      app.casino.users,
      app.casino.wallet,
      app.casino.fair,
      app.casino.games,
    );
    await fresh.start();
    expect(fresh.view().round).toBeGreaterThan(round);
    // La manche interrompue n'a pas de numéro : elle n'entre pas dans l'historique, elle est marquée annulée.
    expect(fresh.view().history).toEqual(view().history);
    expect((await c.get(`/api/fair/rounds/${round}`)).json()).toMatchObject({ voided: true });
    const { rows } = await pool.query<{ server_seed: string }>(
      'SELECT server_seed FROM fair_commits WHERE id = $1',
      [round],
    );
    expect(rows[0]!.server_seed).toMatch(/^[0-9a-f]{64}$/);
    // La table d'origine ne peut plus régler cette manche : sa graine est révélée, elle n'a plus de mise.
    await spin();
    await next();
    expect((await auditLedger(pool)).ok).toBe(true);
  });

  it('temps réel : état, règlement personnel et salon de discussion', async () => {
    const a = await profile();
    const g = await guest();
    const sa = await socket(a.c);
    const sg = await socket(g.c);
    const anon = await socket();
    try {
      const joined = await ask<{ view: LiveRouletteView; mine: unknown; chat: ChatMessage[] }>(
        sa,
        'join',
        ROULETTE_LIVE,
      );
      expect(joined.view.round).toBe(view().round);
      expect(joined.mine).toBeNull();
      await ask(sg, 'join', ROULETTE_LIVE);
      await ask(anon, 'join', ROULETTE_LIVE);
      expect(await ask(anon, 'join', 'inconnue')).toMatchObject({ code: 'no_table' });

      // Une mise : tout le monde voit le total, le joueur reçoit son règlement.
      const players = once<LiveRouletteView['players']>(anon, 'roulette:players');
      await bet(a.c, straight(4, 40));
      expect(await players).toEqual([{ name: a.name, total: 40 }]);
      const state = once<LiveRouletteView>(sg, 'roulette:state');
      const settled = once<{ round: number; payout: number; balance: number }>(
        sa,
        'roulette:settled',
      );
      const v = await spin();
      expect((await state).number).toBe(v.number);
      const s = await settled;
      expect(s).toMatchObject({
        round: v.round,
        payout: roulettePayout(straight(4, 40), v.number!),
      });
      expect(s.balance).toBe(await app.casino.wallet.balance(a.id));
      await next();

      // Salon : profils seulement, messages nettoyés et diffusés.
      expect(await ask(sg, 'chat:send', { room: ROULETTE_LIVE, text: 'salut' })).toMatchObject({
        code: 'profile_only',
      });
      expect(await ask(anon, 'chat:send', { room: ROULETTE_LIVE, text: 'salut' })).toMatchObject({
        code: 'unauthorized',
      });
      const msg = once<ChatMessage>(sg, 'chat:msg');
      expect(
        await ask(sa, 'chat:send', { room: ROULETTE_LIVE, text: '  Bonne   chance !  ' }),
      ).toEqual({
        ok: true,
      });
      expect(await msg).toMatchObject({ text: 'Bonne chance !' });
      expect(await ask(sa, 'chat:send', { room: ROULETTE_LIVE, text: 'encore' })).toMatchObject({
        code: 'rate_limited',
      });
      expect(
        await ask(sa, 'chat:send', { room: ROULETTE_LIVE, text: 'va sur https://exemple.fr' }),
      ).toMatchObject({ code: 'bad_message' });
      const again = await ask<{ chat: ChatMessage[] }>(anon, 'join', ROULETTE_LIVE);
      expect(again.chat.at(-1)?.text).toBe('Bonne chance !');
    } finally {
      sa.close();
      sg.close();
      anon.close();
    }
  });

  it('connexion temps réel refusée depuis une autre origine', async () => {
    await expect(socket(undefined, 'https://ailleurs.example')).rejects.toThrow();
  });

  it('les délais des phases sont ceux annoncés', async () => {
    const v = view();
    expect(v.endsAt).toBeGreaterThan(0);
    const t = await spin();
    expect(t.endsAt - t.serverNow).toBeLessThanOrEqual(
      ROULETTE_LIVE_SPIN_MS + ROULETTE_LIVE_RESULT_MS,
    );
    await next();
  });
});
