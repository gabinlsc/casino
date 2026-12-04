import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type pg from 'pg';
import type { FastifyInstance } from 'fastify';
import {
  STARTING_CHIPS,
  dailyChallenges,
  parisDay,
  type BoardView,
  type RewardsView,
  type SeasonView,
} from '@casino/shared';
import { buildApp } from './app';
import { SESSION_IDLE_MS } from './social/results';
import { inTx } from './users/service';
import { auditLedger } from './wallet/audit';
import { TestClient, fakeProfiles, glscSid } from './test-http';
import { TEST_DB, freshDb, testEnv } from './test-helpers';

const PIDS = Array.from({ length: 40 }, (_, i) => (i + 1).toString(16).padStart(16, 'd'));
const NAMES = Object.fromEntries(PIDS.map((p, i) => [p, `Soc${i + 1}`]));
let seq = 0;
const rid = () => `soc-${Date.now()}-${++seq}`;

type Player = { c: TestClient; id: string; name: string; pid: string };

describe.skipIf(!TEST_DB)('classements, défis, succès, saisons, résultats', () => {
  let pool: pg.Pool;
  let app: FastifyInstance;
  let file: string;
  let n = 0;
  let p = 0;
  const profile = async (): Promise<Player> => {
    const c = new TestClient(app, `198.27.0.${++n}`);
    const pid = PIDS[p++]!;
    c.cookies.set('glsc_sid', glscSid(pid));
    const me = (await c.get('/api/me')).json<{ user: { id: string } }>();
    await c.post('/api/me/adult', { adult: true });
    return { c, id: me.user.id, name: NAMES[pid]!, pid };
  };
  /** Partie réglée insérée directement (dates et gains choisis). */
  const play = async (
    userId: string,
    game: string,
    stake: number,
    payout: number,
    at: Date = new Date(),
    place: number | null = null,
  ) => {
    const r = await pool.query<{ id: string }>(
      `INSERT INTO rounds (user_id, game, status, stake, payout, idem_key, created_at, settled_at)
       VALUES ($1, $2, 'settled', $3, $4, $5, $6, $6) RETURNING id`,
      [userId, game, stake, payout, rid(), at],
    );
    await pool.query(
      `INSERT INTO plays (user_id, round_id, game, stake, payout, created_at, place)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [userId, r.rows[0]!.id, game, stake, payout, at, place],
    );
  };
  const board = async (c: TestClient, path: string) => {
    const r = await c.get(`/api/leaderboards/${path}`);
    expect(r.statusCode, r.body).toBe(200);
    return r.json<BoardView>();
  };

  beforeAll(async () => {
    pool = await freshDb();
    file = join(await mkdtemp(join(tmpdir(), 'casino-results-')), 'casino', 'results.jsonl');
    app = await buildApp(testEnv({ PROFILES_URL: 'http://profiles:3301', RESULTS_FILE: file }), {
      db: pool,
      fetchImpl: fakeProfiles(NAMES),
    });
  });
  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  it('classements : profils seulement, et chaque onglet donne MON rang dans CET onglet', async () => {
    const [a, b, c] = [await profile(), await profile(), await profile()];
    const guest = new TestClient(app, '198.27.1.1');
    await guest.guest();
    const g = (await guest.get('/api/me')).json<{ user: { id: string } }>().user.id;
    // a : gros gain au dés ; b : petit gain au blackjack ; c : perte ; l'invité gagne gros (jamais classé).
    await play(a.id, 'dice', 100, 5_000);
    await play(b.id, 'blackjack', 100, 250);
    await play(b.id, 'blackjack', 100, 200);
    await play(c.id, 'dice', 1_000, 0);
    await play(g, 'dice', 100, 99_000);

    const week = await board(a.c, 'semaine');
    expect(week.rows.map((r) => [r.name, r.value])).toEqual([
      [a.name, 4_900],
      [b.name, 250],
      [c.name, -1_000],
    ]);
    expect(week.me).toMatchObject({ rank: 1, value: 4_900 });
    expect(week.total).toBe(3);
    expect(week.since).not.toBeNull();
    // Même joueur, autre onglet : autre rang (le bug « même rang partout » ne doit pas exister).
    const bj = await board(a.c, 'jeu?game=blackjack');
    expect(bj.rows.map((r) => r.name)).toEqual([b.name]);
    expect(bj.me).toBeNull();
    expect((await board(b.c, 'jeu?game=blackjack')).me).toMatchObject({ rank: 1, value: 250 });
    expect((await board(c.c, 'semaine')).me).toMatchObject({ rank: 3 });
    expect((await board(c.c, 'jeu?game=dice')).me).toMatchObject({ rank: 2, value: -1_000 });

    // Fortune : solde + jetons engagés, profils seulement (5 000 chacun ici : ex æquo).
    const fortune = await board(c.c, 'fortune');
    expect(fortune.rows.every((r) => r.value === STARTING_CHIPS)).toBe(true);
    expect(fortune.rows.every((r) => r.rank === 1)).toBe(true);
    expect(fortune.me).toMatchObject({ rank: 1 });

    // Plus gros coup : multiplicateur ou jetons, par jeu ou tous jeux (jamais le poker).
    await play(b.id, 'crash', 10, 1_000);
    const mult = await board(a.c, 'coup?metric=mult');
    expect(mult.rows.map((r) => [r.name, r.value, r.detail])).toEqual([
      [b.name, 100, 'Crash'],
      [a.name, 50, 'Dés'],
    ]);
    expect(mult.me).toMatchObject({ rank: 2, value: 50 });
    const chips = await board(a.c, 'coup?metric=chips');
    expect(chips.rows.map((r) => [r.name, r.value])).toEqual([
      [a.name, 4_900],
      [b.name, 990],
    ]);
    expect(chips.me).toMatchObject({ rank: 1 });
    expect((await board(a.c, 'coup?metric=mult&game=crash')).me).toBeNull();
    expect((await a.c.get('/api/leaderboards/coup?game=poker-cash')).statusCode).toBe(400);
    expect((await a.c.get('/api/leaderboards/jeu')).statusCode).toBe(400);
    expect((await a.c.get('/api/leaderboards/jeu?game=nope')).statusCode).toBe(400);
    expect((await a.c.get('/api/leaderboards/nope')).statusCode).toBe(404);
    expect((await a.c.get('/api/leaderboards/coup?metric=x')).statusCode).toBe(400);

    // Poker : gain net en tables, places en Sit & Go (victoires, puis deuxièmes places).
    await play(a.id, 'poker-cash', 1_000, 1_800);
    await play(c.id, 'poker-cash', 1_000, 200);
    await play(a.id, 'poker-sng', 500, 1_950, new Date(), 1);
    await play(b.id, 'poker-sng', 500, 1_050, new Date(), 2);
    await play(b.id, 'poker-sng', 500, 1_950, new Date(), 1);
    await play(c.id, 'poker-sng', 500, 1_050, new Date(), 2);
    const pc = await board(c.c, 'poker-cash');
    expect(pc.rows.map((r) => [r.name, r.value])).toEqual([
      [a.name, 800],
      [c.name, -800],
    ]);
    expect(pc.me).toMatchObject({ rank: 2 });
    const sng = await board(c.c, 'poker-sng');
    expect(sng.rows.map((r) => [r.name, r.value, r.detail])).toEqual([
      [b.name, 1, '1 deuxième place · 2 tournois'],
      [a.name, 1, '0 deuxième place · 1 tournoi'],
      [c.name, 0, '1 deuxième place · 1 tournoi'],
    ]);
    expect(sng.me).toMatchObject({ rank: 3 });
    // Un invité voit les classements, sans rang.
    expect((await board(guest, 'semaine')).me).toBeNull();
    expect(
      (await new TestClient(app, '198.27.1.2').get('/api/leaderboards/fortune')).statusCode,
    ).toBe(200);
  });

  it('semaine et saison : seules les parties de la période comptent (heure de Paris)', async () => {
    const a = await profile();
    const old = new Date(Date.now() - 40 * 86_400_000);
    await play(a.id, 'wheel', 100, 10_000, old);
    expect((await board(a.c, 'semaine')).me).toBeNull();
    expect((await board(a.c, 'jeu?game=wheel')).me).toBeNull();
    // Le plus gros coup, lui, est de toujours.
    expect((await board(a.c, 'coup?metric=chips&game=wheel')).me).toMatchObject({ value: 9_900 });
  });

  it('mon rang est donné même au-delà des 50 premiers', async () => {
    const pl = [];
    for (let i = 0; i < 3; i++) pl.push(await profile());
    for (let i = 0; i < 60; i++)
      await pool
        .query<{ id: string }>(
          `WITH u AS (INSERT INTO users (kind, display_name, glsc_pid, adult_at)
           VALUES ('profile', $1, $2, now()) RETURNING id)
         SELECT id FROM u`,
          [`Rempli${i}`, (0xa0000 + i).toString(16).padStart(16, '0')],
        )
        .then((r) => play(r.rows[0]!.id, 'plinko', 10, 10 + 100 * (i + 1)));
    await play(pl[0]!.id, 'plinko', 10, 11);
    const v = await board(pl[0]!.c, 'jeu?game=plinko');
    expect(v.rows).toHaveLength(50);
    expect(v.total).toBe(61);
    expect(v.me).toMatchObject({ rank: 61, value: 1 });
  });

  it('défis du jour : progression, récompense une seule fois, refus si pas réussi', async () => {
    const a = await profile();
    const view = (await a.c.get('/api/rewards')).json<RewardsView>();
    expect(view.day).toBe(parisDay(Date.now()));
    expect(view.challenges.map((c) => c.id)).toEqual(dailyChallenges(view.day).map((c) => c.id));
    expect(view.challenges.every((c) => c.progress === 0 && !c.claimed)).toBe(true);
    const first = view.challenges[0]!;
    const r = await a.c.post(`/api/rewards/challenges/${first.id}/claim`);
    expect(r.json()).toMatchObject({ code: 'not_done' });
    expect((await a.c.post('/api/rewards/challenges/nope/claim')).statusCode).toBe(404);

    // Réussir les trois défis du jour (parties ajoutées sur mesure).
    for (const c of dailyChallenges(view.day)) {
      const game = c.game ?? 'dice';
      const k = c.kind === 'games' ? c.target : c.kind === 'mult' ? 1 : c.target;
      for (let i = 0; i < k; i++)
        await play(
          a.id,
          c.kind === 'games' ? ['dice', 'wheel', 'plinko', 'mines', 'crash', 'roulette'][i]! : game,
          10,
          c.kind === 'mult' ? 10 * c.target : 20,
        );
    }
    const before = await app.casino.wallet.balance(a.id);
    let total = 0;
    for (const c of dailyChallenges(view.day)) {
      const got = await a.c.post(`/api/rewards/challenges/${c.id}/claim`);
      expect(got.statusCode, got.body).toBe(200);
      total += c.reward;
      expect((await a.c.post(`/api/rewards/challenges/${c.id}/claim`)).json()).toMatchObject({
        code: 'already_claimed',
      });
    }
    expect(await app.casino.wallet.balance(a.id)).toBe(before + total);
    const after = (await a.c.get('/api/rewards')).json<RewardsView>();
    expect(after.challenges.every((c) => c.claimed && c.progress >= c.target)).toBe(true);
    expect((await auditLedger(pool)).ok).toBe(true);
  });

  it('succès : débloqués par les vraies parties, récompense une fois ; pause : pas de récompense', async () => {
    const a = await profile();
    expect((await a.c.post('/api/rewards/achievements/first-play/claim')).json()).toMatchObject({
      code: 'not_done',
    });
    // Une vraie partie de dés, par l'API.
    const r = await a.c.post('/api/games/dice/play', {
      requestId: rid(),
      bet: { amount: 10, chance: 5_000, over: false },
    });
    expect(r.statusCode, r.body).toBe(200);
    const view = (await a.c.get('/api/rewards')).json<RewardsView>();
    expect(view.achievements.find((x) => x.id === 'first-play')).toMatchObject({
      progress: 1,
      claimed: false,
    });
    const before = await app.casino.wallet.balance(a.id);
    const got = (await a.c.post('/api/rewards/achievements/first-play/claim')).json<{
      reward: number;
      wallet: { balance: number };
    }>();
    expect(got.reward).toBe(100);
    expect(got.wallet.balance).toBe(before + 100);
    expect((await a.c.post('/api/rewards/achievements/first-play/claim')).json()).toMatchObject({
      code: 'already_claimed',
    });
    expect((await a.c.post('/api/rewards/achievements/nope/claim')).statusCode).toBe(404);

    // Pause volontaire : les récompenses attendent.
    await play(a.id, 'dice', 10, 200);
    await a.c.post('/api/me/pause', { kind: '24h' });
    expect((await a.c.post('/api/rewards/achievements/mult-10/claim')).json()).toMatchObject({
      code: 'paused',
    });
    // Export RGPD.
    const exp = (await a.c.get('/api/me/export')).body;
    expect(exp).toContain('first-play');
    expect((await auditLedger(pool)).ok).toBe(true);
  });

  it('saison mensuelle : palmarès des 10 premiers puis tous les soldes à 5 000, une seule fois', async () => {
    const seasons = app.casino.seasons;
    await pool.query('DELETE FROM season_ranks; DELETE FROM seasons');
    const jan = Date.parse('2027-01-15T12:00:00Z');
    expect(await seasons.check(jan)).toBeNull();
    expect(await seasons.check(jan)).toBeNull();
    const [a, b] = [await profile(), await profile()];
    await app.casino.wallet.claimDaily(a.id); // a : 6 000
    // Le 1er février à 00 h 30, heure de Paris (31 janvier 23 h 30 UTC) : nouvelle saison.
    const feb = Date.parse('2027-01-31T23:30:00Z');
    expect(await seasons.check(feb)).toBe('2027-01');
    expect(await seasons.check(feb)).toBeNull();
    expect(await app.casino.wallet.balance(a.id)).toBe(STARTING_CHIPS);
    expect(await app.casino.wallet.balance(b.id)).toBe(STARTING_CHIPS);
    const { rows } = await pool.query<{ n: string }>(
      `SELECT count(*) AS n FROM ledger_accounts WHERE kind = 'player' AND closed_at IS NULL
       AND user_id IS NOT NULL AND balance <> $1`,
      [STARTING_CHIPS],
    );
    expect(Number(rows[0]!.n)).toBe(0);
    const pal = (await a.c.get('/api/leaderboards/seasons')).json<{ seasons: SeasonView[] }>();
    expect(pal.seasons).toHaveLength(1);
    expect(pal.seasons[0]!.month).toBe('2027-01');
    expect(pal.seasons[0]!.rows).toHaveLength(10);
    expect(pal.seasons[0]!.rows[0]).toMatchObject({ rank: 1 });
    expect(pal.seasons[0]!.rows.some((r) => r.name === a.name)).toBe(true);
    expect((await auditLedger(pool)).ok).toBe(true);
  });

  it('results.jsonl : une ligne par séance de profil, une seule fois, jamais les invités ni l’entraînement', async () => {
    const results = app.casino.results;
    // Tout ce qui précède est clos d'office (séances anciennes vues d'une heure plus tard).
    const later = Date.now() + 2 * 60 * 60_000;
    await results.closeSessions(later);
    await results.flush();
    const base = (await readFile(file, 'utf8')).split('\n').filter(Boolean).length;
    expect(base).toBeGreaterThan(0);

    const a = await profile();
    const guest = new TestClient(app, '198.27.2.1');
    await guest.guest();
    const g = (await guest.get('/api/me')).json<{ user: { id: string } }>().user.id;
    const t0 = Date.now();
    await play(a.id, 'roulette', 100, 0, new Date(t0));
    await play(a.id, 'roulette', 100, 360, new Date(t0 + 1000));
    await play(g, 'roulette', 100, 360, new Date(t0));
    // Entraînement : aucune ligne « plays » (la partie gratuite n'est jamais enregistrée).
    await a.c.post('/api/games/dice/play', {
      requestId: rid(),
      training: true,
      bet: { amount: 10, chance: 5_000, over: false },
    });
    // Séance encore ouverte : rien.
    expect(await results.closeSessions(t0 + 2000)).toBe(0);
    expect(await results.closeSessions(t0 + 1000 + SESSION_IDLE_MS + 1)).toBe(1);
    expect(await results.flush()).toBe(1);
    expect(await results.flush()).toBe(0);
    const lines = (await readFile(file, 'utf8')).split('\n').filter(Boolean);
    expect(lines).toHaveLength(base + 1);
    const rec = JSON.parse(lines.at(-1)!) as Record<string, unknown>;
    expect(rec).toMatchObject({
      v: 1,
      game: 'casino',
      mode: 'roulette',
      players: [{ name: a.name, pid: a.pid, bot: false, rank: 1, won: true, score: 160 }],
    });
    expect(rec['t']).toBe(Math.floor((t0 + 1000) / 1000));
    expect(String(rec['id'])).toMatch(/^casino:\d+$/);
    expect(lines.join('\n')).not.toContain('"bot":true');

    // Arrêt entre l'écriture et sa confirmation : relu au démarrage, jamais écrit deux fois ; ligne coupée terminée.
    const { rows } = await pool.query<{ id: string }>(
      'SELECT id FROM results_outbox ORDER BY id DESC LIMIT 1',
    );
    await pool.query('UPDATE results_outbox SET written_at = NULL WHERE id = $1', [rows[0]!.id]);
    await writeFile(file, '{"v":1,"t":1,"game":"casino","mo', { flag: 'a' });
    const fresh = await buildApp(
      testEnv({ PROFILES_URL: 'http://profiles:3301', RESULTS_FILE: file }),
      { db: pool, fetchImpl: fakeProfiles(NAMES) },
    );
    expect(await fresh.casino.results.flush()).toBe(0);
    await fresh.close();
    const again = (await readFile(file, 'utf8')).split('\n');
    expect(again.filter((l) => l.includes(`"id":"casino:${rows[0]!.id}"`))).toHaveLength(1);
    expect(again.at(-1)).toBe('');

    // Sit & Go : une seule partie, tous les profils classés par place.
    const [s1, s2] = [await profile(), await profile()];
    await play(s1.id, 'poker-sng', 500, 0, new Date(t0), 2);
    await play(s2.id, 'poker-sng', 500, 1_950, new Date(t0), 1);
    await play(g, 'poker-sng', 500, 0, new Date(t0), 3);
    const ids = (
      await pool.query<{ round_id: string }>(
        `SELECT round_id FROM plays WHERE game = 'poker-sng' AND user_id = ANY($1::uuid[])`,
        [[s1.id, s2.id, g]],
      )
    ).rows.map((r) => Number(r.round_id));
    await inTx(pool, (tx) => results.tournament(tx, ids, t0));
    await inTx(pool, (tx) => results.tournament(tx, ids, t0));
    expect(await results.closeSessions(later)).toBe(0);
    expect(await results.flush()).toBe(1);
    const sng = JSON.parse((await readFile(file, 'utf8')).trim().split('\n').at(-1)!) as {
      mode: string;
      players: unknown[];
    };
    expect(sng.mode).toBe('poker-sng');
    expect(sng.players).toEqual([
      { name: s2.name, pid: s2.pid, bot: false, rank: 1, won: true, score: 1_450 },
      { name: s1.name, pid: s1.pid, bot: false, rank: 2, won: false, score: -500 },
    ]);

    // Suppression du compte : le joueur disparaît de ce qui n'est pas encore écrit.
    // (Comparaison du fichier entier : un autre test peut avoir écrit une séance de mines, selon les défis du jour.)
    const beforeDelete = await readFile(file, 'utf8');
    await play(a.id, 'mines', 100, 300, new Date(t0));
    await results.closeSessions(later);
    const del = await a.c.del('/api/me', { confirm: a.name });
    expect(del.statusCode, del.body).toBe(200);
    expect(await results.flush()).toBe(0);
    expect(await readFile(file, 'utf8')).toBe(beforeDelete);
    // Purge : rien de récent n'est effacé.
    expect(await results.purge()).toBe(0);
  });
});
