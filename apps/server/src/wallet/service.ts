import type pg from 'pg';
import {
  PLAY_BLOCK_MESSAGES,
  STARTING_CHIPS,
  dailyBonus,
  nextStreak,
  parisDay,
  refillAmount,
  type WalletHistoryItem,
  type WalletView,
} from '@casino/shared';
import type { Db } from '../db/pool';
import { AppError } from '../http-error';
import { inTx, type UserService } from '../users/service';
import { post, systemAccount, userAccount } from './ledger';
import { Rounds, type Round } from './rounds';

export type { WalletView } from '@casino/shared';
export type HistoryItem = WalletHistoryItem;

/**
 * Ce qu'une manche restée ouverte devient : terminée (issue déterminée), remboursée, ou laissée ouverte (le joueur
 * est encore en train de jouer).
 */
export type RecoveryDecision = { payout: number; state?: unknown } | 'refund' | 'keep';
export type RoundRecovery = (
  round: Round<unknown>,
  tx: pg.PoolClient,
) => RecoveryDecision | Promise<RecoveryDecision>;

const yesterdayOf = (day: string): string => {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
};

export class WalletService {
  readonly rounds: Rounds;
  private readonly recoveries = new Map<string, RoundRecovery>();

  constructor(
    private readonly db: Db,
    private readonly users: UserService,
  ) {
    this.rounds = new Rounds(db);
  }

  /** Dotation de départ, dans la transaction de création du compte (une seule fois : clé unique). */
  async grantWelcome(tx: pg.PoolClient, userId: string): Promise<void> {
    const [bonus, player] = await Promise.all([
      systemAccount(tx, 'bonus', this.db),
      userAccount(tx, userId, 'player'),
    ]);
    await userAccount(tx, userId, 'escrow');
    await post(tx, {
      idemKey: `welcome:${userId}`,
      kind: 'welcome',
      legs: [
        { account: bonus, amount: -STARTING_CHIPS },
        { account: player, amount: STARTING_CHIPS },
      ],
    });
  }

  async balance(userId: string, q: Pick<pg.PoolClient, 'query'> = this.db): Promise<number> {
    const { rows } = await q.query<{ balance: number }>(
      `SELECT balance FROM ledger_accounts WHERE user_id = $1 AND kind = 'player'`,
      [userId],
    );
    return rows[0]?.balance ?? 0;
  }

  async view(userId: string, now = Date.now()): Promise<WalletView> {
    const today = parisDay(now);
    const { rows } = await this.db.query<{ kind: string; balance: number }>(
      'SELECT kind, balance FROM ledger_accounts WHERE user_id = $1',
      [userId],
    );
    const balance = rows.find((r) => r.kind === 'player')?.balance ?? 0;
    const inPlay = rows.find((r) => r.kind === 'escrow')?.balance ?? 0;
    const last = await this.lastClaim(this.db, userId);
    const claimedToday = last?.day === today;
    const streak = claimedToday ? last.streak : nextStreak(last, yesterdayOf(today));
    const usedToday =
      (
        await this.db.query('SELECT 1 FROM ledger_tx WHERE idem_key = $1', [
          `refill:${userId}:${today}`,
        ])
      ).rowCount === 1;
    const amount = refillAmount(balance);
    return {
      balance,
      inPlay,
      daily: { claimedToday, streak, amount: dailyBonus(streak) },
      refill: { available: amount > 0 && !usedToday, amount, usedToday },
    };
  }

  private async lastClaim(q: Pick<pg.PoolClient, 'query'>, userId: string) {
    const { rows } = await q.query<{ day: string; streak: number }>(
      `SELECT to_char(day, 'YYYY-MM-DD') AS day, streak FROM daily_claims
       WHERE user_id = $1 ORDER BY day DESC LIMIT 1`,
      [userId],
    );
    return rows[0] ?? null;
  }

  /** Les bonus exigent la majorité déclarée et aucune pause en cours (la limite de temps, elle, ne les bloque pas). */
  async assertBonusAllowed(userId: string, now: number): Promise<void> {
    const block = (await this.users.responsible(userId, now))?.block;
    if (block === 'adult' || block === 'paused')
      throw new AppError(403, PLAY_BLOCK_MESSAGES[block], block);
  }

  /** Bonus quotidien : une fois par jour de Paris, série +100 par jour consécutif (plafond 7). */
  async claimDaily(userId: string, now = Date.now()): Promise<{ amount: number; streak: number }> {
    return inTx(this.db, async (tx) => {
      const player = await userAccount(tx, userId, 'player');
      await tx.query('SELECT 1 FROM ledger_accounts WHERE id = $1 FOR UPDATE', [player]);
      await this.assertBonusAllowed(userId, now);
      const today = parisDay(now);
      const last = await this.lastClaim(tx, userId);
      if (last?.day === today)
        throw new AppError(409, 'bonus du jour déjà récupéré', 'already_claimed');
      const streak = nextStreak(last, yesterdayOf(today));
      const amount = dailyBonus(streak);
      await tx.query(
        'INSERT INTO daily_claims (user_id, day, streak, amount) VALUES ($1, $2, $3, $4)',
        [userId, today, streak, amount],
      );
      const bonus = await systemAccount(tx, 'bonus', this.db);
      await post(tx, {
        idemKey: `daily:${userId}:${today}`,
        kind: 'daily',
        meta: { streak },
        legs: [
          { account: bonus, amount: -amount },
          { account: player, amount },
        ],
      });
      return { amount, streak };
    });
  }

  /**
   * Jetons offerts (défi du jour, succès…), du compte bonus vers le joueur, dans la transaction appelante.
   * Rejouée (même clé), l'opération ne crédite rien et renvoie faux.
   */
  async grant(
    tx: pg.PoolClient,
    userId: string,
    amount: number,
    idemKey: string,
    kind: string,
    meta: Record<string, unknown> = {},
  ): Promise<boolean> {
    const [bonus, player] = await Promise.all([
      systemAccount(tx, 'bonus', this.db),
      userAccount(tx, userId, 'player'),
    ]);
    const res = await post(tx, {
      idemKey,
      kind,
      meta,
      legs: [
        { account: bonus, amount: -amount },
        { account: player, amount },
      ],
    });
    return !res.replayed;
  }

  /** Renflouement : une fois par jour, si le solde est sous 100, il remonte à 2 000. */
  async refill(userId: string, now = Date.now()): Promise<{ amount: number }> {
    return inTx(this.db, async (tx) => {
      const player = await userAccount(tx, userId, 'player');
      const { rows } = await tx.query<{ balance: number }>(
        'SELECT balance FROM ledger_accounts WHERE id = $1 FOR UPDATE',
        [player],
      );
      await this.assertBonusAllowed(userId, now);
      const amount = refillAmount(rows[0]!.balance);
      if (amount === 0)
        throw new AppError(409, 'renflouement possible seulement sous 100 jetons', 'not_eligible');
      const bonus = await systemAccount(tx, 'bonus', this.db);
      const res = await post(tx, {
        idemKey: `refill:${userId}:${parisDay(now)}`,
        kind: 'refill',
        legs: [
          { account: bonus, amount: -amount },
          { account: player, amount },
        ],
      });
      if (res.replayed)
        throw new AppError(409, 'renflouement déjà utilisé aujourd’hui', 'already_claimed');
      return { amount };
    });
  }

  async history(userId: string, limit = 50): Promise<HistoryItem[]> {
    const { rows } = await this.db.query<{
      created_at: Date;
      kind: string;
      amount: number;
      balance_after: number;
      game: string | null;
      round_id: number | null;
    }>(
      `SELECT t.created_at, t.kind, e.amount, e.balance_after, t.meta->>'game' AS game, t.round_id
       FROM ledger_entries e
       JOIN ledger_accounts a ON a.id = e.account_id AND a.kind = 'player'
       JOIN ledger_tx t ON t.id = e.tx_id
       WHERE a.user_id = $1 ORDER BY e.id DESC LIMIT $2`,
      [userId, limit],
    );
    return rows.map((r) => ({
      at: r.created_at.toISOString(),
      kind: r.kind,
      amount: r.amount,
      balanceAfter: r.balance_after,
      game: r.game,
      roundId: r.round_id,
    }));
  }

  /**
   * Suppression du compte (RGPD) : les manches ouvertes sont remboursées, puis le solde restant retourne à la maison
   * et les comptes sont fermés. Le grand livre reste intègre et anonyme (plus aucun lien avec le joueur).
   */
  async closeAccounts(tx: pg.PoolClient, userId: string): Promise<void> {
    const open = await tx.query<{ id: number }>(
      `SELECT id FROM rounds WHERE user_id = $1 AND status = 'open' ORDER BY id`,
      [userId],
    );
    for (const r of open.rows) await this.rounds.refund(tx, r.id, 'account_deleted');
    const { rows } = await tx.query<{ id: number; balance: number }>(
      `SELECT id, balance FROM ledger_accounts WHERE user_id = $1 ORDER BY id FOR UPDATE`,
      [userId],
    );
    const house = await systemAccount(tx, 'house', this.db);
    for (const a of rows) {
      if (a.balance !== 0)
        await post(tx, {
          idemKey: `close:${a.id}`,
          kind: 'account_closed',
          legs: [
            { account: a.id, amount: -a.balance },
            { account: house, amount: a.balance },
          ],
        });
      await tx.query('UPDATE ledger_accounts SET closed_at = now() WHERE id = $1', [a.id]);
    }
  }

  /** Comment reprendre une manche de `game` restée ouverte après une panne (par défaut : remboursement). */
  registerRecovery(game: string, fn: RoundRecovery): void {
    this.recoveries.set(game, fn);
  }

  /**
   * Reprise au démarrage (et périodiquement) : chaque manche ouverte inactive depuis `idleMs` est terminée si son
   * issue est déterminée, sinon remboursée. Chaque manche dans sa propre transaction, verrouillée.
   */
  async recoverOpenRounds(idleMs: number): Promise<{ settled: number; refunded: number }> {
    const { rows } = await this.db.query<{ id: number }>(
      `SELECT id FROM rounds WHERE status = 'open' AND updated_at < now() - make_interval(secs => $1)
       ORDER BY id LIMIT 500`,
      [idleMs / 1000],
    );
    let settled = 0;
    let refunded = 0;
    for (const { id } of rows) {
      await inTx(this.db, async (tx) => {
        const r = await this.rounds.get(tx, { id }, true);
        if (!r || r.status !== 'open') return;
        const fn = this.recoveries.get(r.game);
        const decision: RecoveryDecision = fn ? await fn(r, tx) : 'refund';
        if (decision === 'keep') return;
        if (decision === 'refund') {
          await this.rounds.refund(tx, id, 'recovered');
          refunded++;
        } else {
          await this.rounds.settle(tx, id, decision.payout, decision.state);
          settled++;
        }
      });
    }
    return { settled, refunded };
  }
}
