import { randomBytes } from 'node:crypto';
import type pg from 'pg';
import type { z } from 'zod';
import {
  TRAINING_GAMES,
  fairDraws,
  gameById,
  playRequestSchema,
  type Draws,
  type FairRef,
  type PlayResponse,
} from '@casino/shared';
import type { Db } from '../db/pool';
import type { FairService } from '../fair/service';
import { AppError } from '../http-error';
import { inTx, type UserService } from '../users/service';
import type { WalletService } from '../wallet/service';

/** Jeu joué en un coup : une mise, un tirage, un résultat (roulette, machines à sous, dés, plinko, roue…). */
export interface OneShotGame<B, O> {
  id: string;
  schema: z.ZodType<B>;
  /** Forme canonique de la mise (regroupements…), avant le calcul de la mise totale. */
  normalize?: (bet: B) => B;
  stake: (bet: B) => number;
  play: (bet: B, draws: Draws) => { outcome: O; payout: number };
}

interface StoredRound<B, O> {
  bet: B;
  fair: FairRef & { seedId: number };
  outcome: O;
}

const publicFair = (f: FairRef): FairRef => ({
  serverHash: f.serverHash,
  clientSeed: f.clientSeed,
  nonce: f.nonce,
});

/**
 * Moteur des jeux contre la maison. Une partie en un coup tient dans UNE transaction : contrôles du jeu
 * responsable, mise débitée (manche ouverte), nonce consommé, tirage, règlement, statistiques. Rien n'est jamais
 * à moitié fait ; la même requête rejouée renvoie le résultat d'origine sans nouvelle mise.
 */
export class GameEngine {
  private readonly oneShot = new Map<string, OneShotGame<unknown, unknown>>();

  constructor(
    private readonly db: Db,
    private readonly users: UserService,
    private readonly wallet: WalletService,
    private readonly fair: FairService,
  ) {}

  register<B, O>(game: OneShotGame<B, O>): void {
    this.oneShot.set(game.id, game as OneShotGame<unknown, unknown>);
  }

  private game(id: string): OneShotGame<unknown, unknown> {
    const g = this.oneShot.get(id);
    if (!g || !gameById(id)) throw new AppError(404, 'jeu inconnu', 'no_game');
    return g;
  }

  private parse(id: string, raw: unknown) {
    const g = this.game(id);
    const req = playRequestSchema.parse(raw);
    let bet = g.schema.parse(req.bet);
    if (g.normalize) bet = g.normalize(bet);
    const stake = g.stake(bet);
    const max = gameById(id)!.maxBet!;
    if (stake > max)
      throw new AppError(400, `mise maximale : ${max.toLocaleString('fr-FR')} jetons`, 'max_bet');
    return { g, req, bet, stake };
  }

  async play(userId: string, gameId: string, raw: unknown): Promise<PlayResponse<unknown>> {
    const { g, req, bet, stake } = this.parse(gameId, raw);
    if (req.training) return this.train(userId, g, bet, stake);
    return inTx(this.db, async (tx) => {
      await this.users.assertCanPlay(userId, tx);
      const { round, replayed } = await this.wallet.rounds.open(tx, {
        userId,
        game: gameId,
        stake,
        idemKey: `${userId}:${gameId}:${req.requestId}`,
        state: { bet },
      });
      if (replayed) return this.replay(tx, userId, round.id);
      const draw = await this.fair.next(tx, userId);
      const { outcome, payout } = g.play(bet, draw.draws);
      const fair = {
        seedId: draw.seedId,
        serverHash: draw.serverHash,
        clientSeed: draw.clientSeed,
        nonce: draw.nonce,
      };
      const stored: StoredRound<unknown, unknown> = { bet, fair, outcome };
      await this.wallet.rounds.settle(tx, round.id, payout, stored);
      await tx.query(
        'INSERT INTO plays (user_id, round_id, game, stake, payout) VALUES ($1, $2, $3, $4, $5)',
        [userId, round.id, gameId, stake, payout],
      );
      await this.users.touchPlay(userId, tx);
      return {
        roundId: round.id,
        stake,
        payout,
        outcome,
        balance: await this.wallet.balance(userId, tx),
        fair: publicFair(fair),
      };
    });
  }

  /** Même requête reçue deux fois (double clic, réseau) : le résultat déjà enregistré, sans rien rejouer. */
  private async replay(
    tx: pg.PoolClient,
    userId: string,
    roundId: number,
  ): Promise<PlayResponse<unknown>> {
    const r = await this.wallet.rounds.get<StoredRound<unknown, unknown>>(tx, { id: roundId });
    if (!r || r.status !== 'settled') throw new AppError(409, 'partie en cours', 'in_progress');
    return {
      roundId,
      stake: r.stake,
      payout: r.payout!,
      outcome: r.state.outcome,
      balance: await this.wallet.balance(userId, tx),
      fair: publicFair(r.state.fair),
      replayed: true,
    };
  }

  /** Entraînement : sans jetons ni classement, tirage indépendant ; 5 parties par jeu, à vie. */
  private async train(
    userId: string,
    g: OneShotGame<unknown, unknown>,
    bet: unknown,
    stake: number,
  ): Promise<PlayResponse<unknown>> {
    return inTx(this.db, async (tx) => {
      await this.users.assertCanPlay(userId, tx);
      const { rows } = await tx.query<{ used: number }>(
        `INSERT INTO training_counts (user_id, game, used) VALUES ($1, $2, 1)
         ON CONFLICT (user_id, game) DO UPDATE SET used = training_counts.used + 1
           WHERE training_counts.used < $3
         RETURNING used`,
        [userId, g.id, TRAINING_GAMES],
      );
      if (!rows[0])
        throw new AppError(409, 'parties d’entraînement épuisées pour ce jeu', 'training_done');
      const { outcome, payout } = g.play(
        bet,
        fairDraws(randomBytes(32).toString('hex'), 'training', 0),
      );
      await this.users.touchPlay(userId, tx);
      return {
        roundId: null,
        stake,
        payout,
        outcome,
        balance: await this.wallet.balance(userId, tx),
        fair: null,
        trainingLeft: TRAINING_GAMES - rows[0].used,
      };
    });
  }

  async trainingLeft(userId: string, gameId: string): Promise<number> {
    const { rows } = await this.db.query<{ used: number }>(
      'SELECT used FROM training_counts WHERE user_id = $1 AND game = $2',
      [userId, gameId],
    );
    return TRAINING_GAMES - (rows[0]?.used ?? 0);
  }

  async exportFor(userId: string): Promise<Record<string, unknown>> {
    const [plays, training] = await Promise.all([
      this.db.query(
        'SELECT game, stake, payout, round_id, created_at FROM plays WHERE user_id = $1 ORDER BY id',
        [userId],
      ),
      this.db.query('SELECT game, used FROM training_counts WHERE user_id = $1', [userId]),
    ]);
    return { plays: plays.rows, training: training.rows };
  }
}
