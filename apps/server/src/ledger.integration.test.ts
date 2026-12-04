import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type pg from 'pg';
import type { FastifyInstance } from 'fastify';
import { REFILL_TO, STARTING_CHIPS, type MeResponse } from '@casino/shared';
import { buildApp } from './app';
import { inTx } from './users/service';
import { auditLedger } from './wallet/audit';
import {
  HOUSE_SHARDS,
  InsufficientFunds,
  houseAccount,
  post,
  systemAccount,
  userAccount,
} from './wallet/ledger';
import type { WalletService, WalletView } from './wallet/service';
import { TestClient } from './test-http';
import { TEST_DB, freshDb, testEnv } from './test-helpers';

const DAY = 86_400_000;

describe.skipIf(!TEST_DB)('grand livre : invariants, concurrence, reprise après panne', () => {
  let pool: pg.Pool;
  let app: FastifyInstance;
  let wallet: WalletService;
  let n = 0;
  const client = () => new TestClient(app, `198.18.${Math.floor(n / 250)}.${(n++ % 250) + 1}`);
  const newGuest = async () => (await client().guest()).id;
  const balance = (userId: string) => wallet.balance(userId);
  const expectAuditOk = async () => {
    const a = await auditLedger(pool);
    expect(a).toMatchObject({
      ok: true,
      total: 0,
      accountMismatches: [],
      unbalancedTx: [],
      negative: [],
      escrowMismatches: [],
    });
    return a;
  };
  /** Joue une manche complète : mise puis gain `payout` (0 = perdue). */
  const play = (userId: string, stake: number, payout: number, key = `${Math.random()}`) =>
    inTx(pool, async (tx) => {
      const { round } = await wallet.rounds.open(tx, {
        userId,
        game: 'test',
        stake,
        idemKey: `${userId}:test:${key}`,
        state: {},
      });
      return wallet.rounds.settle(tx, round.id, payout);
    });

  beforeAll(async () => {
    pool = await freshDb();
    app = await buildApp(testEnv(), { db: pool });
    wallet = app.casino.wallet;
  });
  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  it('dotation de départ : 5 000 jetons, créés par le compte bonus, une seule fois', async () => {
    const id = await newGuest();
    expect(await balance(id)).toBe(STARTING_CHIPS);
    await inTx(pool, (tx) => wallet.grantWelcome(tx, id)); // rejouée : sans effet
    expect(await balance(id)).toBe(STARTING_CHIPS);
    const a = await expectAuditOk();
    expect(a.issued).toBe(STARTING_CHIPS * (await pool.query('SELECT 1 FROM users')).rowCount!);
  });

  describe('garde-fous de la base', () => {
    it('un solde modifié sans écriture fait échouer la transaction', async () => {
      const id = await newGuest();
      await expect(
        pool.query(
          `UPDATE ledger_accounts SET balance = balance + 1 WHERE user_id = $1 AND kind = 'player'`,
          [id],
        ),
      ).rejects.toThrow(/sans écriture/);
      expect(await balance(id)).toBe(STARTING_CHIPS);
    });

    it('une transaction déséquilibrée est refusée au COMMIT', async () => {
      const id = await newGuest();
      const acc = await userAccount(pool, id, 'player');
      await expect(
        inTx(pool, async (tx) => {
          const t = await tx.query<{ id: number }>(
            `INSERT INTO ledger_tx (idem_key, kind) VALUES ('manual-1', 'x') RETURNING id`,
          );
          await tx.query(`UPDATE ledger_accounts SET balance = balance + 10 WHERE id = $1`, [acc]);
          await tx.query(
            `INSERT INTO ledger_entries (tx_id, account_id, amount, balance_after) VALUES ($1, $2, 10, $3)`,
            [t.rows[0]!.id, acc, STARTING_CHIPS + 10],
          );
        }),
      ).rejects.toThrow(/déséquilibrée/);
      await expect(
        inTx(pool, (tx) =>
          post(tx, { idemKey: 'x2', kind: 'x', legs: [{ account: acc, amount: 5 }] }),
        ),
      ).rejects.toThrow(/déséquilibrée/);
      await expect(
        inTx(pool, (tx) =>
          post(tx, {
            idemKey: 'x3',
            kind: 'x',
            legs: [
              { account: acc, amount: 0.5 },
              { account: 1, amount: -0.5 },
            ],
          }),
        ),
      ).rejects.toThrow(/montant invalide/);
    });

    it('le grand livre est en ajout seul', async () => {
      await expect(pool.query('UPDATE ledger_entries SET amount = amount + 1')).rejects.toThrow(
        /ajout seul/,
      );
      await expect(pool.query('DELETE FROM ledger_entries')).rejects.toThrow(/ajout seul/);
      await expect(pool.query('DELETE FROM ledger_tx')).rejects.toThrow(/ajout seul/);
      await expect(pool.query('TRUNCATE ledger_entries CASCADE')).rejects.toThrow(/ajout seul/);
    });

    it('un solde de joueur ne devient jamais négatif', async () => {
      const id = await newGuest();
      await expect(play(id, STARTING_CHIPS + 1, 0)).rejects.toBeInstanceOf(InsufficientFunds);
      expect(await balance(id)).toBe(STARTING_CHIPS);
      const acc = await userAccount(pool, id, 'player');
      const house = await systemAccount(pool, 'house', pool);
      await expect(
        inTx(pool, (tx) =>
          post(tx, {
            idemKey: `drain:${id}`,
            kind: 'x',
            legs: [
              { account: acc, amount: -(STARTING_CHIPS + 1) },
              { account: house, amount: STARTING_CHIPS + 1 },
            ],
          }),
        ),
      ).rejects.toBeInstanceOf(InsufficientFunds);
      await expectAuditOk();
    });
  });

  describe('idempotence et concurrence', () => {
    it('la maison est répartie en 16 comptes : chaque manche réglée n’en verrouille qu’un', async () => {
      const ids = await Promise.all(
        Array.from({ length: HOUSE_SHARDS * 2 }, (_, k) => houseAccount(pool, k, {})),
      );
      expect(new Set(ids).size).toBe(HOUSE_SHARDS);
      expect(ids[0]).toBe(await systemAccount(pool, 'house', pool));
      expect(ids[HOUSE_SHARDS + 3]).toBe(ids[3]);
      // Des manches réglées touchent plusieurs comptes de la maison ; l'audit reste juste.
      const id = await newGuest();
      for (let i = 0; i < 6; i++) await play(id, 10, i % 2 ? 0 : 20);
      const { rows } = await pool.query<{ n: string }>(
        `SELECT count(DISTINCT e.account_id) AS n FROM ledger_entries e
         JOIN ledger_accounts a ON a.id = e.account_id AND a.kind = 'house'`,
      );
      expect(Number(rows[0]!.n)).toBeGreaterThan(1);
      await expectAuditOk();
    });

    it('même clé rejouée, en série ou en parallèle : un seul mouvement', async () => {
      const id = await newGuest();
      const acc = await userAccount(pool, id, 'player');
      const house = await systemAccount(pool, 'house', pool);
      const once = () =>
        inTx(pool, (tx) =>
          post(tx, {
            idemKey: `same:${id}`,
            kind: 'x',
            legs: [
              { account: acc, amount: -100 },
              { account: house, amount: 100 },
            ],
          }),
        );
      const results = await Promise.all(Array.from({ length: 20 }, once));
      expect(results.filter((r) => !r.replayed)).toHaveLength(1);
      expect((await once()).replayed).toBe(true);
      expect(await balance(id)).toBe(STARTING_CHIPS - 100);
    });

    it('50 mises simultanées de 300 sur 5 000 : exactement 16 passent, aucun double débit', async () => {
      const id = await newGuest();
      const settled = await Promise.allSettled(
        Array.from({ length: 50 }, (_, i) => play(id, 300, 0, `c${i}`)),
      );
      const ok = settled.filter((s) => s.status === 'fulfilled').length;
      const refused = settled.filter(
        (s) => s.status === 'rejected' && s.reason instanceof InsufficientFunds,
      ).length;
      expect(ok).toBe(16);
      expect(refused).toBe(34);
      expect(await balance(id)).toBe(STARTING_CHIPS - 16 * 300);
      await expectAuditOk();
    });

    it('deux onglets envoient la même mise (même identifiant) : une seule manche, un seul débit', async () => {
      const id = await newGuest();
      const open = () =>
        inTx(pool, (tx) =>
          wallet.rounds.open(tx, {
            userId: id,
            game: 'test',
            stake: 700,
            idemKey: `${id}:test:tab`,
            state: {},
          }),
        );
      const res = await Promise.all(Array.from({ length: 8 }, open));
      expect(new Set(res.map((r) => r.round.id)).size).toBe(1);
      expect(res.filter((r) => !r.replayed)).toHaveLength(1);
      expect(await balance(id)).toBe(STARTING_CHIPS - 700);
      // Un autre joueur ne peut pas réutiliser la clé.
      const other = await newGuest();
      await expect(
        inTx(pool, (tx) =>
          wallet.rounds.open(tx, {
            userId: other,
            game: 'test',
            stake: 1,
            idemKey: `${id}:test:tab`,
            state: {},
          }),
        ),
      ).rejects.toMatchObject({ code: 'idem_conflict' });
      await expectAuditOk();
    });

    it('opérations aléatoires concurrentes de plusieurs joueurs : invariants tenus à chaque étape', async () => {
      const players = await Promise.all(Array.from({ length: 6 }, newGuest));
      let seed = 12345;
      const rnd = (k: number) => {
        seed = (seed * 1103515245 + 12345) % 2 ** 31;
        return seed % k;
      };
      for (let batch = 0; batch < 8; batch++) {
        await Promise.allSettled(
          Array.from({ length: 25 }, async (_, i) => {
            const user = players[rnd(players.length)]!;
            const stake = 1 + rnd(900);
            const op = rnd(4);
            return inTx(pool, async (tx) => {
              const { round } = await wallet.rounds.open(tx, {
                userId: user,
                game: 'test',
                stake,
                idemKey: `${user}:rand:${batch}:${i}`,
                state: {},
              });
              if (op === 0) await wallet.rounds.addStake(tx, round, 1 + rnd(200), 'double');
              if (op === 1) return wallet.rounds.refund(tx, round.id, 'test');
              if (op === 2) return; // reste ouverte
              return wallet.rounds.settle(tx, round.id, rnd(3) * stake);
            });
          }),
        );
        await expectAuditOk();
      }
    });
  });

  describe('manches', () => {
    it('gain, perte, remboursement, relance : comptes exacts, règlement idempotent', async () => {
      const id = await newGuest();
      await play(id, 1000, 2500); // +1 500
      await play(id, 400, 0); // −400
      expect(await balance(id)).toBe(STARTING_CHIPS + 1100);
      const r = await inTx(pool, async (tx) => {
        const { round } = await wallet.rounds.open(tx, {
          userId: id,
          game: 'test',
          stake: 500,
          idemKey: `${id}:test:multi`,
          state: { step: 1 },
        });
        await wallet.rounds.addStake(tx, round, 500, 'double');
        await wallet.rounds.addStake(tx, round, 500, 'double'); // rejouée
        return round;
      });
      expect(await balance(id)).toBe(STARTING_CHIPS + 1100 - 1000);
      expect((await wallet.view(id)).inPlay).toBe(1000);
      await expectAuditOk();
      await inTx(pool, (tx) => wallet.rounds.settle(tx, r.id, 2000));
      await inTx(pool, (tx) => wallet.rounds.settle(tx, r.id, 999_999)); // déjà réglée : sans effet
      await inTx(pool, (tx) => wallet.rounds.refund(tx, r.id, 'x')); // idem
      expect(await balance(id)).toBe(STARTING_CHIPS + 1100 + 1000);
      await expect(inTx(pool, (tx) => wallet.rounds.lockOpen(tx, r.id))).rejects.toMatchObject({
        code: 'round_closed',
      });
      const refunded = await inTx(pool, async (tx) => {
        const { round } = await wallet.rounds.open(tx, {
          userId: id,
          game: 'test',
          stake: 300,
          idemKey: `${id}:test:ref`,
          state: {},
        });
        return wallet.rounds.refund(tx, round.id, 'test');
      });
      expect(refunded).toMatchObject({ status: 'refunded', payout: 300 });
      expect(await balance(id)).toBe(STARTING_CHIPS + 2100);
      const h = await wallet.history(id);
      expect(h[0]).toMatchObject({ kind: 'refund', amount: 300, game: 'test' });
      expect(h.at(-1)).toMatchObject({
        kind: 'welcome',
        amount: STARTING_CHIPS,
        balanceAfter: STARTING_CHIPS,
      });
      await expectAuditOk();
    });

    it('mise invalide refusée', async () => {
      const id = await newGuest();
      for (const stake of [-1, 1.5, Number.NaN])
        await expect(play(id, stake, 0)).rejects.toMatchObject({ code: 'bad_stake' });
    });
  });

  describe('reprise après panne', () => {
    it('manche ouverte au moment d’un crash : remboursée au redémarrage', async () => {
      const id = await newGuest();
      await inTx(pool, (tx) =>
        wallet.rounds.open(tx, {
          userId: id,
          game: 'test',
          stake: 1200,
          idemKey: `${id}:crash`,
          state: {},
        }),
      );
      expect(await balance(id)).toBe(STARTING_CHIPS - 1200);
      const done = await wallet.recoverOpenRounds(0);
      expect(done.refunded).toBeGreaterThanOrEqual(1);
      expect(await balance(id)).toBe(STARTING_CHIPS);
      await expectAuditOk();
    });

    it('issue déjà déterminée : la manche est terminée proprement', async () => {
      const id = await newGuest();
      wallet.registerRecovery('determined', (r) => ({ payout: r.stake * 3 }));
      await inTx(pool, (tx) =>
        wallet.rounds.open(tx, {
          userId: id,
          game: 'determined',
          stake: 100,
          idemKey: `${id}:det`,
          state: {},
        }),
      );
      await wallet.recoverOpenRounds(0);
      expect(await balance(id)).toBe(STARTING_CHIPS + 200);
      await expectAuditOk();
    });

    it('les manches récentes ne sont reprises qu’après le délai d’inactivité', async () => {
      const id = await newGuest();
      await inTx(pool, (tx) =>
        wallet.rounds.open(tx, {
          userId: id,
          game: 'test',
          stake: 50,
          idemKey: `${id}:recent`,
          state: {},
        }),
      );
      await wallet.recoverOpenRounds(30 * 60_000);
      expect((await wallet.view(id)).inPlay).toBe(50);
      await wallet.recoverOpenRounds(0);
    });

    it('connexion coupée au milieu d’une transaction : rien n’est appliqué', async () => {
      const id = await newGuest();
      const victim = await pool.connect();
      await victim.query('BEGIN');
      await wallet.rounds.open(victim, {
        userId: id,
        game: 'test',
        stake: 999,
        idemKey: `${id}:kill`,
        state: {},
      });
      const pid = (await victim.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')).rows[0]!
        .pid;
      victim.on('error', () => undefined);
      await pool.query('SELECT pg_terminate_backend($1)', [pid]);
      await expect(victim.query('COMMIT')).rejects.toThrow();
      victim.release(true);
      expect(await balance(id)).toBe(STARTING_CHIPS);
      expect(
        (await pool.query('SELECT 1 FROM rounds WHERE idem_key = $1', [`${id}:kill`])).rowCount,
      ).toBe(0);
      await expectAuditOk();
    });
  });

  describe('bonus quotidien et renflouement', () => {
    it('bonus : une fois par jour, série +100 plafonnée, série cassée après un jour manqué', async () => {
      const id = await newGuest();
      const t0 = Date.parse('2026-12-01T10:00:00Z');
      const amounts: number[] = [];
      for (let d = 0; d < 9; d++) amounts.push((await wallet.claimDaily(id, t0 + d * DAY)).amount);
      expect(amounts).toEqual([1000, 1100, 1200, 1300, 1400, 1500, 1600, 1700, 1700]);
      await expect(wallet.claimDaily(id, t0 + 8 * DAY + 3600_000)).rejects.toMatchObject({
        code: 'already_claimed',
      });
      expect((await wallet.claimDaily(id, t0 + 10 * DAY)).streak).toBe(1); // jour 10 manqué
      expect(await balance(id)).toBe(STARTING_CHIPS + 12_500 + 1000);
      await expectAuditOk();
    });

    it('bonus réclamé dans deux onglets en même temps : versé une fois', async () => {
      const id = await newGuest();
      const res = await Promise.allSettled(Array.from({ length: 10 }, () => wallet.claimDaily(id)));
      expect(res.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect(await balance(id)).toBe(STARTING_CHIPS + 1000);
    });

    it('renflouement : sous 100 seulement, jusqu’à 2 000, une fois par jour', async () => {
      const id = await newGuest();
      await expect(wallet.refill(id)).rejects.toMatchObject({ code: 'not_eligible' });
      await play(id, STARTING_CHIPS - 40, 0);
      expect(await balance(id)).toBe(40);
      const res = await Promise.allSettled(Array.from({ length: 5 }, () => wallet.refill(id)));
      expect(res.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect(await balance(id)).toBe(REFILL_TO);
      await play(id, REFILL_TO, 0);
      await expect(wallet.refill(id)).rejects.toMatchObject({ code: 'already_claimed' });
      expect((await wallet.refill(id, Date.now() + DAY)).amount).toBe(REFILL_TO);
      await expectAuditOk();
    });

    it('bonus refusés pendant une pause ou sans majorité', async () => {
      const c = client();
      const { id } = await c.guest();
      await c.post('/api/me/pause', { kind: '24h' });
      await expect(wallet.claimDaily(id)).rejects.toMatchObject({ code: 'paused' });
      await expect(wallet.refill(id)).rejects.toMatchObject({ code: 'paused' });
    });
  });

  describe('API et RGPD', () => {
    it('portefeuille par l’API : solde dans /me, bonus, historique', async () => {
      const c = client();
      await c.guest();
      const me = (await c.get('/api/me')).json<MeResponse & { wallet: WalletView }>();
      expect(me.wallet).toMatchObject({ balance: STARTING_CHIPS, inPlay: 0 });
      expect(me.wallet.daily).toEqual({ claimedToday: false, streak: 1, amount: 1000 });
      const claim = await c.post('/api/wallet/daily');
      expect(claim.json()).toMatchObject({
        amount: 1000,
        wallet: { balance: STARTING_CHIPS + 1000 },
      });
      expect((await c.post('/api/wallet/daily')).statusCode).toBe(409);
      expect((await c.post('/api/wallet/refill')).statusCode).toBe(409);
      const hist = (await c.get('/api/wallet/history')).json<{ items: { kind: string }[] }>();
      expect(hist.items.map((i) => i.kind)).toEqual(['daily', 'welcome']);
      expect((await client().get('/api/wallet')).statusCode).toBe(401);
    });

    it('suppression du compte : manches remboursées, solde rendu à la maison, livre intact et anonyme', async () => {
      const c = client();
      const { id, name } = await c.guest();
      await inTx(pool, (tx) =>
        wallet.rounds.open(tx, {
          userId: id,
          game: 'test',
          stake: 800,
          idemKey: `${id}:del`,
          state: {},
        }),
      );
      const exp = (await c.get('/api/me/export')).json<{ ledger: unknown[]; rounds: unknown[] }>();
      expect(exp.ledger.length).toBeGreaterThanOrEqual(3);
      expect(exp.rounds).toHaveLength(1);
      const before = await auditLedger(pool);
      expect((await c.del('/api/me', { confirm: name })).statusCode).toBe(200);
      const after = await expectAuditOk();
      expect(after.issued).toBe(before.issued);
      const { rows } = await pool.query(
        `SELECT count(*)::int AS n FROM ledger_accounts WHERE user_id = $1`,
        [id],
      );
      expect(rows[0]).toEqual({ n: 0 });
      const { rows: closed } = await pool.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM ledger_accounts WHERE user_id IS NULL AND kind IN ('player','escrow')
         AND closed_at IS NOT NULL AND balance = 0`,
      );
      expect(closed[0]!.n).toBeGreaterThanOrEqual(2);
    });
  });

  it.skipIf(spawnSync('psql', ['--version']).status !== 0)(
    'cadeau de la maison (deploy.sh grant) : écriture bonus → joueur, noms piégés refusés, audit intact',
    async () => {
      const sql = fileURLToPath(new URL('../../../infra/admin/grant.sql', import.meta.url));
      const grant = (name: string, amount: string) =>
        spawnSync(
          'psql',
          ['-q', TEST_DB!, '-v', `name=${name}`, '-v', `amount=${amount}`, '-f', sql],
          {
            encoding: 'utf8',
          },
        );
      const id = await newGuest();
      await pool.query(
        `UPDATE users SET kind = 'profile', glsc_pid = 'abcdefabcdef0001', display_name = 'Cadeau' WHERE id = $1`,
        [id],
      );
      const before = await balance(id);
      const ok = grant('Cadeau', '25000');
      expect(ok.status, ok.stderr).toBe(0);
      expect(ok.stderr).toMatch(/\+25000 jetons pour « Cadeau »/);
      expect(await balance(id)).toBe(before + 25_000);
      const h = await wallet.history(id);
      expect(h[0]).toMatchObject({ kind: 'gift', amount: 25_000 });

      expect(grant("x'; DROP TABLE users; --", '5').stderr).toMatch(/aucun profil/);
      expect(grant('Cadeau', '0').stderr).toMatch(/montant invalide/);
      expect(grant('Cadeau', '1; select 1').status).not.toBe(0);
      expect(await balance(id)).toBe(before + 25_000);
      expect(
        execFileSync('psql', ['-Atc', 'SELECT count(*) > 0 FROM users', TEST_DB!])
          .toString()
          .trim(),
      ).toBe('t');
      await expectAuditOk();
    },
  );
});
