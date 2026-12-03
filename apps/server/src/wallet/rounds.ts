import type pg from 'pg';
import { isChipAmount } from '@casino/shared';
import { AppError } from '../http-error';
import { post, systemAccount, userAccount } from './ledger';

/**
 * Manches de jeu. Le cycle complet d'une mise est atomique :
 *   ouverture  : joueur → séquestre (mise), dans la même transaction que la création de la manche ;
 *   relance    : joueur → séquestre (doubler, séparer, assurance…) ;
 *   règlement  : séquestre → maison (toutes les mises), maison → joueur (gain) ;
 *   remboursement : séquestre → joueur.
 * Invariant : le séquestre d'un joueur = somme des mises de ses manches ouvertes (vérifié par l'audit).
 */

export interface Round<S = Record<string, unknown>> {
  id: number;
  user_id: string | null;
  game: string;
  status: 'open' | 'settled' | 'refunded';
  stake: number;
  payout: number | null;
  idem_key: string;
  state: S;
  created_at: Date;
  updated_at: Date;
}

export interface OpenInput<S> {
  userId: string;
  game: string;
  stake: number;
  /** Clé unique de la requête du client (ex. `${userId}:${game}:${requestId}`). */
  idemKey: string;
  state: S;
}

const ROUND_COLS =
  'id, user_id, game, status, stake, payout, idem_key, state, created_at, updated_at';

function assertStake(n: number): void {
  if (!isChipAmount(n)) throw new AppError(400, 'mise invalide', 'bad_stake');
}

export class Rounds {
  /** `cacheKey` : un objet propre à la base (cache des identifiants maison/bonus). */
  constructor(private readonly cacheKey: object) {}

  /**
   * Ouvre une manche et débite la mise. Rejouée avec la même clé : renvoie la manche existante, sans nouveau débit.
   */
  async open<S extends object>(
    tx: pg.PoolClient,
    input: OpenInput<S>,
  ): Promise<{ round: Round<S>; replayed: boolean }> {
    assertStake(input.stake);
    const ins = await tx.query<Round<S>>(
      `INSERT INTO rounds (user_id, game, stake, idem_key, state) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (idem_key) DO NOTHING RETURNING ${ROUND_COLS}`,
      [input.userId, input.game, input.stake, input.idemKey, input.state],
    );
    if (!ins.rows[0]) {
      const prev = await this.get<S>(tx, { idemKey: input.idemKey });
      if (!prev || prev.user_id !== input.userId || prev.game !== input.game)
        throw new AppError(409, 'identifiant de requête déjà utilisé', 'idem_conflict');
      return { round: prev, replayed: true };
    }
    const round = ins.rows[0];
    if (input.stake > 0) {
      const [player, escrow] = await Promise.all([
        userAccount(tx, input.userId, 'player'),
        userAccount(tx, input.userId, 'escrow'),
      ]);
      await post(tx, {
        idemKey: `bet:${round.id}`,
        kind: 'bet',
        roundId: round.id,
        meta: { game: input.game },
        legs: [
          { account: player, amount: -input.stake },
          { account: escrow, amount: input.stake },
        ],
      });
    }
    return { round, replayed: false };
  }

  async get<S>(
    q: Pick<pg.PoolClient, 'query'>,
    by: { id: number } | { idemKey: string },
    lock = false,
  ): Promise<Round<S> | null> {
    const [col, val] = 'id' in by ? ['id', by.id] : ['idem_key', by.idemKey];
    const { rows } = await q.query<Round<S>>(
      `SELECT ${ROUND_COLS} FROM rounds WHERE ${col} = $1${lock ? ' FOR UPDATE' : ''}`,
      [val],
    );
    return rows[0] ?? null;
  }

  /** Manche ouverte, verrouillée pour la durée de la transaction (une décision à la fois). */
  async lockOpen<S>(tx: pg.PoolClient, id: number, userId?: string): Promise<Round<S>> {
    const r = await this.get<S>(tx, { id }, true);
    if (!r || (userId !== undefined && r.user_id !== userId))
      throw new AppError(404, 'manche introuvable', 'no_round');
    if (r.status !== 'open') throw new AppError(409, 'manche terminée', 'round_closed');
    return r;
  }

  /** Mise supplémentaire sur une manche ouverte (doubler, séparer, assurance). Idempotente par `key`. */
  async addStake(
    tx: pg.PoolClient,
    round: Round<unknown>,
    amount: number,
    key: string,
  ): Promise<void> {
    assertStake(amount);
    if (amount === 0 || !round.user_id) return;
    const [player, escrow] = await Promise.all([
      userAccount(tx, round.user_id, 'player'),
      userAccount(tx, round.user_id, 'escrow'),
    ]);
    const res = await post(tx, {
      idemKey: `stake:${round.id}:${key}`,
      kind: 'bet',
      roundId: round.id,
      meta: { game: round.game },
      legs: [
        { account: player, amount: -amount },
        { account: escrow, amount },
      ],
    });
    if (!res.replayed) {
      await tx.query('UPDATE rounds SET stake = stake + $2, updated_at = now() WHERE id = $1', [
        round.id,
        amount,
      ]);
      round.stake += amount;
    }
  }

  async saveState<S>(tx: pg.PoolClient, id: number, state: S): Promise<void> {
    await tx.query('UPDATE rounds SET state = $2, updated_at = now() WHERE id = $1', [id, state]);
  }

  /** Règle la manche : les mises vont à la maison, la maison paie `payout`. Sans effet si déjà terminée. */
  async settle<S>(tx: pg.PoolClient, id: number, payout: number, state?: S): Promise<Round<S>> {
    assertStake(payout);
    const r = await this.get<S>(tx, { id }, true);
    if (!r) throw new AppError(404, 'manche introuvable', 'no_round');
    if (r.status !== 'open') return r;
    const house = await systemAccount(tx, 'house', this.cacheKey);
    const legs = [{ account: house, amount: r.stake - payout }];
    if (r.user_id) {
      const [player, escrow] = await Promise.all([
        userAccount(tx, r.user_id, 'player'),
        userAccount(tx, r.user_id, 'escrow'),
      ]);
      legs.push({ account: escrow, amount: -r.stake }, { account: player, amount: payout });
    }
    await post(tx, {
      idemKey: `settle:${id}`,
      kind: payout > 0 ? 'win' : 'loss',
      roundId: id,
      meta: { game: r.game, stake: r.stake, payout },
      legs,
    });
    const { rows } = await tx.query<Round<S>>(
      `UPDATE rounds SET status = 'settled', payout = $2, state = COALESCE($3, state), updated_at = now(),
         settled_at = now() WHERE id = $1 RETURNING ${ROUND_COLS}`,
      [id, payout, state === undefined ? null : state],
    );
    return rows[0]!;
  }

  /** Rembourse toutes les mises de la manche. Sans effet si déjà terminée. */
  async refund<S>(tx: pg.PoolClient, id: number, reason: string): Promise<Round<S>> {
    const r = await this.get<S>(tx, { id }, true);
    if (!r) throw new AppError(404, 'manche introuvable', 'no_round');
    if (r.status !== 'open') return r;
    if (r.user_id && r.stake > 0) {
      const [player, escrow] = await Promise.all([
        userAccount(tx, r.user_id, 'player'),
        userAccount(tx, r.user_id, 'escrow'),
      ]);
      await post(tx, {
        idemKey: `refund:${id}`,
        kind: 'refund',
        roundId: id,
        meta: { game: r.game, reason },
        legs: [
          { account: escrow, amount: -r.stake },
          { account: player, amount: r.stake },
        ],
      });
    }
    const { rows } = await tx.query<Round<S>>(
      `UPDATE rounds SET status = 'refunded', payout = $2, updated_at = now(), settled_at = now()
       WHERE id = $1 RETURNING ${ROUND_COLS}`,
      [id, r.stake],
    );
    return rows[0]!;
  }
}
