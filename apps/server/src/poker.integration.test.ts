import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type pg from 'pg';
import type { FastifyInstance } from 'fastify';
import {
  POKER_CASH,
  POKER_SNG,
  SNG_BUY_IN,
  PK_BANK_MS,
  PK_DISCONNECT_GRACE_MS,
  STARTING_CHIPS,
  hashSeed,
  newDeck,
  pkDeal,
  roundDraws,
  type PokerHandRecord,
  type PokerMine,
  type PokerView,
  type SngLobby,
} from '@casino/shared';
import { buildApp } from './app';
import type { PokerTable } from './poker/table';
import { detectChipDumping } from './poker/collusion';
import { auditLedger } from './wallet/audit';
import { TestClient, fakeProfiles, glscSid } from './test-http';
import { TEST_DB, freshDb, testEnv } from './test-helpers';

const PIDS = Array.from({ length: 120 }, (_, i) => (i + 1).toString(16).padStart(16, 'c'));
const NAMES = Object.fromEntries(PIDS.map((p, i) => [p, `Pk${i + 1}`]));
let seq = 0;
const rid = () => `pk-${Date.now()}-${++seq}`;

type Player = { c: TestClient; id: string; name: string };

describe.skipIf(!TEST_DB)('poker', () => {
  let pool: pg.Pool;
  let app: FastifyInstance;
  let now = Date.now();
  let n = 0;
  let p = 0;
  const profile = async (): Promise<Player> => {
    const c = new TestClient(app, `198.26.0.${++n}`);
    const pid = PIDS[p++]!;
    c.cookies.set('glsc_sid', glscSid(pid));
    const me = (await c.get('/api/me')).json<{ user: { id: string } }>();
    await c.post('/api/me/adult', { adult: true });
    return { c, id: me.user.id, name: NAMES[pid]! };
  };
  const cash = (id: string) => app.casino.pokerCash.tables.get(id)!;
  const sit = (pl: Player, table: string, seat: number, buyIn: number, requestId = rid()) =>
    pl.c.post(`/api/poker/tables/${table}/sit`, { requestId, seat, buyIn });
  const act = (pl: Player, t: PokerTable, action: Record<string, unknown>, step?: number) =>
    pl.c.post(`/api/poker/tables/${t.id}/act`, {
      hand: t.view().hand,
      step: step ?? t.view().steps,
      action,
    });
  const balance = (pl: Player) => app.casino.wallet.balance(pl.id);
  /** Joue la main en cours jusqu'au bout : chacun suit ou checke (ou `choose`). */
  const playHand = async (
    t: PokerTable,
    players: Player[],
    choose: (v: PokerView) => Record<string, unknown> = (v) =>
      v.legal!.check ? { type: 'check' } : { type: 'call' },
  ) => {
    for (let guard = 0; t.phase === 'playing' && guard < 200; guard++) {
      const v = t.view();
      const seat = v.toAct!;
      const pl = players.find((x) => t.seatOf(x.id) === seat)!;
      const res = await act(pl, t, choose(v));
      expect(res.statusCode, res.body).toBe(200);
      await settle(t);
    }
    expect(t.phase).toBe('pause');
  };
  /** Laisse passer les actions différées (joueurs absents) de la file de la table. */
  const settle = (t: PokerTable) => t.serial(() => Promise.resolve());
  const nextHand = async (t: PokerTable) => {
    now = t.endsAt;
    await t.tick();
    await settle(t);
  };

  beforeAll(async () => {
    pool = await freshDb();
    app = await buildApp(testEnv({ PROFILES_URL: 'http://profiles:3301' }), {
      db: pool,
      fetchImpl: fakeProfiles(NAMES),
    });
    app.casino.pokerCash.clock = () => now;
    app.casino.pokerSng.clock = () => now;
  });
  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  it('tables : réservées aux profils, cave dans les limites, une place par joueur', async () => {
    const guest = new TestClient(app, '198.26.1.1');
    await guest.guest();
    expect((await guest.get('/api/poker')).json<{ cash: PokerView[] }>().cash).toHaveLength(3);
    const r = await guest.post('/api/poker/tables/poker-cash-1/sit', {
      requestId: rid(),
      seat: 0,
      buyIn: 500,
    });
    expect(r.json()).toMatchObject({ code: 'profile_only' });

    const a = await profile();
    const b = await profile();
    expect((await sit(a, 'poker-cash-1', 0, 399)).json()).toMatchObject({ code: 'bad_buy_in' });
    expect((await sit(a, 'poker-cash-1', 0, 2001)).json()).toMatchObject({ code: 'bad_buy_in' });
    const key = rid();
    const ok = (await sit(a, 'poker-cash-1', 0, 500, key)).json<{
      mine: PokerMine;
      balance: number;
    }>();
    expect(ok.mine.seat).toBe(0);
    expect(ok.balance).toBe(STARTING_CHIPS - 500);
    // Requête renvoyée : rien ne change.
    expect((await sit(a, 'poker-cash-1', 0, 500, key)).json()).toMatchObject({
      balance: STARTING_CHIPS - 500,
    });
    expect((await sit(a, 'poker-cash-1', 1, 500)).json()).toMatchObject({ code: 'already_seated' });
    expect((await sit(b, 'poker-cash-1', 0, 500)).json()).toMatchObject({ code: 'seat_taken' });
    // Seul à la table : pas de main ; on se lève, la cave revient.
    await cash('poker-cash-1').tick();
    expect(cash('poker-cash-1').phase).toBe('waiting');
    const left = (await a.c.post('/api/poker/tables/poker-cash-1/leave')).json<{ left: boolean }>();
    expect(left.left).toBe(true);
    expect(await balance(a)).toBe(STARTING_CHIPS);
    expect((await auditLedger(pool)).ok).toBe(true);
  });

  it('une main complète : cartes privées, jetons conservés, donne vérifiable après coup', async () => {
    const t = cash('poker-cash-1');
    const [a, b, c] = [await profile(), await profile(), await profile()];
    await sit(a, t.id, 1, 1000);
    await sit(b, t.id, 3, 600);
    await sit(c, t.id, 5, 400);
    await t.tick();
    expect(t.phase).toBe('playing');
    const v = t.view();
    const commitHash = v.serverHash;
    expect(commitHash).toMatch(/^[0-9a-f]{64}$/);
    // Personne ne voit les cartes des autres ; chacun voit les siennes.
    expect(JSON.stringify(v)).not.toMatch(/"hole"/);
    expect(v.seats.every((s) => !s || s.cards === null)).toBe(true);
    const mineA = (await a.c.get(`/api/poker/tables/${t.id}`)).json<{ mine: PokerMine }>().mine;
    expect(mineA.cards).toEqual(t.holeOf(1));
    const asGuest = new TestClient(app, '198.26.1.2');
    await asGuest.guest();
    expect((await asGuest.get(`/api/poker/tables/${t.id}`)).json()).toMatchObject({ mine: null });
    // Pas son tour : refusé.
    const notTurn = [a, b, c].find((x) => t.seatOf(x.id) !== v.toAct)!;
    expect((await act(notTurn, t, { type: 'fold' })).json()).toMatchObject({
      code: 'not_your_turn',
    });
    expect(t.chips()).toBe(2000);
    const hand = v.hand;
    const holes = [1, 3, 5].map((s) => t.holeOf(s));
    await playHand(t, [a, b, c]);
    const done = t.view();
    expect(t.chips()).toBe(2000);
    expect(done.previous!.hand).toBe(hand);
    expect(hashSeed(done.previous!.serverSeed)).toBe(commitHash);
    // Rejouer la donne à partir de la graine révélée redonne les mêmes cartes et le même tableau.
    const deck = roundDraws(done.previous!.serverSeed, POKER_CASH, hand).shuffle(newDeck());
    const replay = pkDeal(
      [
        null,
        { id: a.id, name: a.name, stack: 1000 },
        null,
        { id: b.id, name: b.name, stack: 600 },
        null,
        { id: c.id, name: c.name, stack: 400 },
      ],
      done.button!,
      { small: 10, big: 20 },
      deck,
    );
    expect([1, 3, 5].map((s) => replay.seats[s]!.hole)).toEqual(holes);
    expect(deck.slice(replay.pos, replay.pos + 5)).toEqual(done.board);
    // Abattage : les mains sont montrées à tous.
    expect(done.seats.filter((s) => s?.cards).length).toBe(3);
    expect(done.seats.reduce((x, s) => x + (s?.won ?? 0), 0)).toBeGreaterThan(0);

    // Se lever entre deux mains : le tapis est rendu (gain ou perte = différence avec la cave).
    const stackA = t.seats[1]!.stack;
    await a.c.post(`/api/poker/tables/${t.id}/leave`);
    expect(await balance(a)).toBe(STARTING_CHIPS - 1000 + stackA);
    for (const x of [b, c]) await x.c.post(`/api/poker/tables/${t.id}/leave`);
    const total = (await Promise.all([a, b, c].map(balance))).reduce((x, y) => x + y, 0);
    expect(total).toBe(3 * STARTING_CHIPS);
    expect((await auditLedger(pool)).ok).toBe(true);
  });

  it('décisions : relance minimale, rejeu sans effet, se coucher', async () => {
    const t = cash('poker-cash-1');
    const [a, b] = [await profile(), await profile()];
    await sit(a, t.id, 0, 500);
    await sit(b, t.id, 2, 500);
    await nextHand(t);
    expect(t.phase).toBe('playing');
    const v = t.view();
    const first = [a, b].find((x) => t.seatOf(x.id) === v.toAct)!;
    const other = first === a ? b : a;
    const otherBlind = v.seats[t.seatOf(other.id)]!.bet;
    expect((await act(first, t, { type: 'raise', to: 30 })).json()).toMatchObject({
      code: 'illegal_action',
    });
    const step = t.view().steps;
    expect((await act(first, t, { type: 'raise', to: 60 }, step)).statusCode).toBe(200);
    // La même requête renvoyée n'est pas rejouée.
    expect((await act(first, t, { type: 'raise', to: 60 }, step)).statusCode).toBe(200);
    expect(t.view().steps).toBe(step + 1);
    expect(t.view().toAct).toBe(t.seatOf(other.id));
    await act(other, t, { type: 'fold' });
    expect(t.phase).toBe('pause');
    // Sans abattage, personne ne montre ses cartes.
    expect(t.view().seats.every((s) => !s || s.cards === null)).toBe(true);
    expect(t.seats[t.seatOf(first.id)]!.stack).toBe(500 + otherBlind);
    for (const x of [a, b]) await x.c.post(`/api/poker/tables/${t.id}/leave`);
    expect((await auditLedger(pool)).ok).toBe(true);
  });

  it('temps écoulé : passe ou parole ; deux absences et le joueur se lève à la fin de la main', async () => {
    const t = cash('poker-cash-1');
    const [a, b, c] = [await profile(), await profile(), await profile()];
    await sit(a, t.id, 0, 500);
    await sit(b, t.id, 1, 500);
    await sit(c, t.id, 2, 500);
    const absent = c;
    for (let hand = 0; hand < 2; hand++) {
      await nextHand(t);
      expect(t.phase).toBe('playing');
      for (let guard = 0; t.phase === 'playing' && guard < 50; guard++) {
        const seat = t.view().toAct!;
        if (seat === t.seatOf(absent.id)) {
          now = t.endsAt;
          await t.tick();
        } else
          await act(
            [a, b].find((x) => t.seatOf(x.id) === seat)!,
            t,
            {
              type: t.view().legal!.check ? 'check' : 'call',
            },
          );
        await settle(t);
      }
    }
    // Deux décisions manquées : levé à la fin de la main, avec son tapis.
    await nextHand(t);
    expect(t.seatOf(absent.id)).toBe(-1);
    for (const x of [a, b]) {
      await x.c.post(`/api/poker/tables/${t.id}/leave`);
      await settle(t);
    }
    // Une main a pu démarrer entre-temps : les départs passent leur tour, puis se lèvent après la pause.
    for (let g = 0; g < 5 && t.seats.some(Boolean); g++) await nextHand(t);
    expect(t.seats.every((s) => s === null)).toBe(true);
    const total = (await Promise.all([a, b, c].map(balance))).reduce((x, y) => x + y, 0);
    expect(total).toBe(3 * STARTING_CHIPS);
    expect((await auditLedger(pool)).ok).toBe(true);
  });

  it('recave entre deux mains ; arrêt du serveur en pleine main : chacun récupère son tapis d’avant la main', async () => {
    const t = cash('poker-cash-2');
    const [a, b] = [await profile(), await profile()];
    await sit(a, t.id, 0, 2000);
    await sit(b, t.id, 1, 2000);
    expect(
      (
        await a.c.post(`/api/poker/tables/${t.id}/top-up`, { requestId: rid(), amount: 8500 })
      ).json(),
    ).toMatchObject({ code: 'bad_buy_in' });
    const up = await a.c.post(`/api/poker/tables/${t.id}/top-up`, {
      requestId: rid(),
      amount: 500,
    });
    expect(up.json<{ balance: number }>().balance).toBe(STARTING_CHIPS - 2500);
    await nextHand(t);
    await playHand(t, [a, b]);
    const stacks = [t.seats[0]!.stack, t.seats[1]!.stack];
    expect(stacks[0]! + stacks[1]!).toBe(4500);
    await nextHand(t);
    expect(t.phase).toBe('playing');
    expect(
      (await a.c.post(`/api/poker/tables/${t.id}/top-up`, { requestId: rid(), amount: 10 })).json(),
    ).toMatchObject({ code: 'in_hand' });
    const seated = t.view().seats;
    const first = [a, b].find((x) => t.seatOf(x.id) === t.view().toAct)!;
    await act(first, t, { type: 'raise', to: 300 });
    const hand = t.view().hand;
    expect(seated[0]).not.toBeNull();

    // Redémarrage : nouveau serveur sur la même base.
    const app2 = await buildApp(testEnv({ PROFILES_URL: 'http://profiles:3301' }), {
      db: pool,
      fetchImpl: fakeProfiles(NAMES),
    });
    try {
      await app2.casino.pokerCash.start();
      expect(await app2.casino.wallet.recoverOpenRounds(0)).toMatchObject({ settled: 2 });
      expect(await balance(a)).toBe(STARTING_CHIPS - 2500 + stacks[0]!);
      expect(await balance(b)).toBe(STARTING_CHIPS - 2000 + stacks[1]!);
      // La main interrompue est annulée, sa graine révélée.
      const { rows } = await pool.query<{ voided: boolean; server_seed: string | null }>(
        'SELECT voided, server_seed FROM fair_commits WHERE id = $1',
        [hand],
      );
      expect(rows[0]).toMatchObject({ voided: true });
      expect(rows[0]!.server_seed).not.toBeNull();
      expect((await auditLedger(pool)).ok).toBe(true);
    } finally {
      await app2.close();
    }
    // L'ancienne instance (abandonnée) : on libère les places sans toucher au grand livre.
    t.seats.fill(null);
    t.hand = null;
    t.phase = 'waiting';
  });

  it('supprimer son compte en étant assis : refusé', async () => {
    const a = await profile();
    await sit(a, 'poker-cash-1', 4, 400);
    const r = await a.c.del('/api/me', { confirm: a.name });
    expect(r.json()).toMatchObject({ code: 'poker_seated' });
    await a.c.post('/api/poker/tables/poker-cash-1/leave');
  });

  it('entraînement : 5 mains gratuites décomptées par le serveur, invités compris', async () => {
    const g = new TestClient(app, '198.26.1.9');
    await g.guest();
    const before = (await g.get('/api/poker')).json<{ training: Record<string, number> }>();
    expect(before.training).toEqual({ [POKER_CASH]: 5, [POKER_SNG]: 5 });
    for (let i = 4; i >= 0; i--)
      expect((await g.post('/api/poker/practice', { game: POKER_CASH })).json()).toEqual({
        trainingLeft: i,
      });
    expect((await g.post('/api/poker/practice', { game: POKER_CASH })).json()).toMatchObject({
      code: 'training_done',
    });
    expect((await g.post('/api/poker/practice', { game: POKER_SNG })).json()).toEqual({
      trainingLeft: 4,
    });
  });

  it('réserve de temps : prend le relais à la fin du temps de décision, puis se recharge', async () => {
    const t = cash('poker-cash-1');
    const [a, b] = [await profile(), await profile()];
    await sit(a, t.id, 0, 500);
    await sit(b, t.id, 1, 500);
    await nextHand(t);
    const seat = t.view().toAct!;
    const pl = [a, b].find((x) => t.seatOf(x.id) === seat)!;
    expect(t.view().seats[seat]!.bank).toBe(PK_BANK_MS);
    now = t.endsAt;
    await t.tick();
    // Temps écoulé : la réserve s'ouvre, la décision est encore possible.
    expect(t.view()).toMatchObject({ toAct: seat, usingBank: true });
    expect(t.endsAt).toBe(now + PK_BANK_MS);
    now += 12_000;
    expect((await act(pl, t, { type: 'fold' })).statusCode).toBe(200);
    expect(t.seats[seat]!.bank).toBe(PK_BANK_MS - 12_000);
    // Main suivante : +5 s.
    await nextHand(t);
    expect(t.seats[seat]!.bank).toBe(PK_BANK_MS - 7_000);
    // Réserve épuisée puis temps écoulé : décision d'office.
    const s2 = t.view().toAct!;
    now = t.endsAt;
    await t.tick();
    now = t.endsAt;
    await t.tick();
    await settle(t);
    expect(t.view().toAct === s2 && t.phase === 'playing').toBe(false);
    expect(t.seats[s2]!.bank).toBe(0);
    for (let g = 0; g < 10 && t.phase === 'playing'; g++) {
      now = t.endsAt;
      await t.tick();
      await settle(t);
    }
    for (const x of [a, b]) await x.c.post(`/api/poker/tables/${t.id}/leave`);
    for (let g = 0; g < 5 && t.seats.some(Boolean); g++) await nextHand(t);
    expect((await auditLedger(pool)).ok).toBe(true);
  });

  it('déconnexion : décision d’office après le délai de grâce ; pause (sit out) : plus de cartes', async () => {
    const t = cash('poker-cash-1');
    const [a, b, c] = [await profile(), await profile(), await profile()];
    await sit(a, t.id, 0, 500);
    await sit(b, t.id, 1, 500);
    await sit(c, t.id, 2, 500);
    await nextHand(t);
    const seat = t.view().toAct!;
    const pl = [a, b, c].find((x) => t.seatOf(x.id) === seat)!;
    t.presence(pl.id, false, now);
    expect(t.view().seats[seat]!.disconnected).toBe(true);
    now += PK_DISCONNECT_GRACE_MS - 1;
    await t.tick();
    expect(t.view().toAct).toBe(seat);
    now += 1;
    await t.tick();
    await settle(t);
    expect(t.view().toAct).not.toBe(seat);
    // Reconnexion.
    t.presence(pl.id, true, now);
    expect(t.view().seats[seat]!.disconnected).toBe(false);
    await playHand(t, [a, b, c]);
    // Pause : c ne reçoit plus de cartes, mais garde sa place ; « Je reviens » le remet dans le jeu.
    expect((await c.c.post(`/api/poker/tables/${t.id}/sit-out`, { sitOut: true })).statusCode).toBe(
      200,
    );
    await nextHand(t);
    expect(t.view().seats[2]).toMatchObject({ sittingOut: true, inHand: false });
    await playHand(t, [a, b]);
    await c.c.post(`/api/poker/tables/${t.id}/sit-out`, { sitOut: false });
    await nextHand(t);
    expect(t.view().seats[2]).toMatchObject({ sittingOut: false, inHand: true });
    await playHand(t, [a, b, c]);
    for (const x of [a, b, c]) await x.c.post(`/api/poker/tables/${t.id}/leave`);
    for (let g = 0; g < 5 && t.seats.some(Boolean); g++) await nextHand(t);
    expect(t.seats.every((x) => x === null)).toBe(true);
    expect((await auditLedger(pool)).ok).toBe(true);
  });

  it('anti-collusion : deux comptes de la même connexion ne s’assoient pas à la même table', async () => {
    const t = cash('poker-cash-1');
    const a = await profile();
    const b = await profile();
    // Même adresse IP que a.
    const twin = new TestClient(app, a.c.ip);
    twin.cookies.set('glsc_sid', b.c.cookies.get('glsc_sid')!);
    for (const [k, v] of b.c.cookies) twin.cookies.set(k, v);
    await sit(a, t.id, 0, 500);
    const r = await twin.post(`/api/poker/tables/${t.id}/sit`, {
      requestId: rid(),
      seat: 1,
      buyIn: 500,
    });
    expect(r.json()).toMatchObject({ code: 'same_network' });
    // Depuis sa propre connexion : accepté.
    expect((await sit(b, t.id, 1, 500)).statusCode).toBe(200);
    for (const x of [a, b]) await x.c.post(`/api/poker/tables/${t.id}/leave`);
    for (let g = 0; g < 5 && t.seats.some(Boolean); g++) await nextHand(t);
  });

  it('historique des mains : mes cartes, celles des autres seulement si montrées ; chip dumping signalé', async () => {
    const t = cash('poker-cash-1');
    const [a, b] = [await profile(), await profile()];
    await sit(a, t.id, 0, 2000);
    await sit(b, t.id, 1, 2000);
    // a relance, b se couche à chaque fois après avoir misé : b perd régulièrement au profit de a.
    let hands = 0;
    for (let i = 0; i < 6; i++) {
      await nextHand(t);
      if (t.phase !== 'playing') break;
      for (let g = 0; g < 20 && t.phase === 'playing'; g++) {
        const v = t.view();
        const isA = v.toAct === t.seatOf(a.id);
        const pl = isA ? a : b;
        const action =
          isA && v.legal!.raise
            ? { type: 'raise', to: v.legal!.raise.min }
            : isA
              ? { type: v.legal!.check ? 'check' : 'call' }
              : v.legal!.call > 0 && v.legal!.call < v.seats[v.toAct!]!.stack && g > 0
                ? { type: 'fold' }
                : { type: v.legal!.check ? 'check' : 'call' };
        await act(pl, t, action);
        await settle(t);
      }
      hands++;
    }
    expect(hands).toBeGreaterThanOrEqual(3);
    const list = (await b.c.get('/api/poker/hands')).json<{ hands: PokerHandRecord[] }>().hands;
    expect(list.length).toBe(hands);
    for (const h of list) {
      const me = h.players.find((p) => p.me)!;
      const other = h.players.find((p) => !p.me)!;
      expect(me.cards).toHaveLength(2);
      if (!h.players.every((p) => p.handName)) expect(other.cards).toBeNull();
      expect(h.players.reduce((x, p) => x + p.net, 0)).toBe(0);
      expect(hashSeed(h.serverSeed)).toMatch(/^[0-9a-f]{64}$/);
      expect(h.actions.length).toBeGreaterThan(0);
    }
    // Un invité ne lit pas l'historique d'un autre ; sans session : refusé.
    const anon = new TestClient(app, '198.26.1.30');
    expect((await anon.get('/api/poker/hands')).statusCode).toBe(401);
    // Signalement : seuils abaissés pour le test.
    const lostByB = -list.reduce((x, h) => x + h.players.find((p) => p.me)!.net, 0);
    const flags = await detectChipDumping(pool, { amount: 1, hands: 1 });
    if (lostByB > 0)
      expect(flags).toContainEqual(expect.objectContaining({ loser: b.id, winner: a.id }));
    // Pas deux fois en 24 h.
    expect(
      (await detectChipDumping(pool, { amount: 1, hands: 1 })).filter(
        (f) => f.loser === b.id && f.winner === a.id,
      ),
    ).toHaveLength(0);
    for (const x of [a, b]) await x.c.post(`/api/poker/tables/${t.id}/leave`);
    for (let g = 0; g < 5 && t.seats.some(Boolean); g++) await nextHand(t);
    expect((await auditLedger(pool)).ok).toBe(true);
  });

  it('Sit & Go : départ à 6 inscrits, blinds, éliminations et prix 65/35', async () => {
    const sng = app.casino.pokerSng;
    const players = await Promise.all(Array.from({ length: 6 }, () => profile()));
    const reg = (pl: Player) => pl.c.post(`/api/poker/${POKER_SNG}/register`, { requestId: rid() });
    const r0 = (await reg(players[0]!)).json<{ lobby: SngLobby; balance: number }>();
    expect(r0.balance).toBe(STARTING_CHIPS - SNG_BUY_IN);
    expect((await reg(players[0]!)).json()).toMatchObject({ code: 'already_registered' });
    // Désinscription : rendue.
    await players[0]!.c.post(`/api/poker/${POKER_SNG}/unregister`);
    expect(await balance(players[0]!)).toBe(STARTING_CHIPS);
    for (const pl of players.slice(0, 5)) await reg(pl);
    // 5 inscrits : pas de départ, même longtemps après.
    now += 60 * 60_000;
    await sng.tick();
    expect(sng.lobby(players[0]!.id)).toMatchObject({
      mine: { status: 'registered' },
      running: [],
    });
    expect(sng.lobby().forming!.players).toHaveLength(5);
    await reg(players[5]!);
    expect(sng.lobby().forming).toBeNull();
    const id = sng.lobby().running[0]!.id;
    const t = sng.table(id)!;
    expect(sng.lobby(players[0]!.id).mine).toMatchObject({ id, status: 'playing' });
    expect(t.view().tournament).toMatchObject({ level: 1, prizes: [1950, 1050], players: 6 });
    await sng.tick();
    expect(t.view().blinds).toEqual({ small: 10, big: 20 });
    expect(t.view().serverHash).toMatch(/^[0-9a-f]{64}$/);

    // Chacun pousse tapis jusqu'à ce qu'il ne reste qu'un joueur ; un joueur reste absent (il est mis à blinds).
    const absent = players[3]!;
    for (let guard = 0; t.phase !== 'finished' && guard < 600; guard++) {
      if (t.phase === 'playing') {
        const v = t.view();
        const seat = v.toAct!;
        const pl = players.find((x) => t.seatOf(x.id) === seat)!;
        if (pl === absent) {
          now = t.endsAt;
          await t.tick();
        } else
          await act(
            pl,
            t,
            v.legal!.raise ? { type: 'raise', to: v.legal!.raise.max } : { type: 'call' },
          );
        await settle(t);
      } else {
        now = Math.max(now, t.endsAt);
        await sng.tick(now);
        await settle(t);
      }
      expect(t.chips()).toBe(6 * 1500);
    }
    expect(t.phase).toBe('finished');
    const results = t.view().tournament!.results;
    expect(results.map((r) => r.place)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(results.map((r) => r.prize)).toEqual([1950, 1050, 0, 0, 0, 0]);
    const byName = new Map(players.map((pl) => [pl.name, pl]));
    for (const r of results)
      expect(await balance(byName.get(r.name)!)).toBe(STARTING_CHIPS - SNG_BUY_IN + r.prize);
    // Plus aucune graine en attente pour ce tournoi.
    const pending = await pool.query(
      `SELECT 1 FROM fair_commits WHERE game = $1 AND server_seed IS NULL`,
      [POKER_SNG],
    );
    expect(pending.rowCount).toBe(0);
    expect((await auditLedger(pool)).ok).toBe(true);
    // Le tournoi fini disparaît de la salle d'attente après 2 minutes.
    now += 2 * 60_000;
    await sng.tick();
    expect(sng.lobby().running).toHaveLength(0);
  });

  it('Sit & Go interrompu par un arrêt : inscriptions rendues', async () => {
    const sng = app.casino.pokerSng;
    const players = await Promise.all(Array.from({ length: 6 }, () => profile()));
    for (const pl of players)
      await pl.c.post(`/api/poker/${POKER_SNG}/register`, { requestId: rid() });
    const id = sng.lobby().running[0]!.id;
    await sng.tick();
    expect(sng.table(id)!.phase).toBe('playing');
    const app2 = await buildApp(testEnv({ PROFILES_URL: 'http://profiles:3301' }), {
      db: pool,
      fetchImpl: fakeProfiles(NAMES),
    });
    try {
      await app2.casino.pokerSng.start();
      expect(await app2.casino.wallet.recoverOpenRounds(0)).toMatchObject({ refunded: 6 });
      for (const pl of players) expect(await balance(pl)).toBe(STARTING_CHIPS);
      expect((await auditLedger(pool)).ok).toBe(true);
    } finally {
      await app2.close();
    }
  });
});
