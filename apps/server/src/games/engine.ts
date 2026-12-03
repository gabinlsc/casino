import { randomBytes } from 'node:crypto';
import type pg from 'pg';
import type { z } from 'zod';
import {
  PLAY_BLOCK_MESSAGES,
  TRAINING_GAMES,
  actRequestSchema,
  fairDraws,
  gameById,
  playRequestSchema,
  type Draws,
  type FairRef,
  type PlayResponse,
  type StepResponse,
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

/**
 * Jeu en plusieurs décisions (blackjack, vidéo poker, mines…). Tout le hasard est tiré à l'ouverture (`start`) ;
 * les décisions sont ensuite déterministes. L'état complet reste sur le serveur, le joueur n'en voit que `view`.
 */
export interface StepGame<B, S, A, V> {
  id: string;
  schema: z.ZodType<B>;
  actionSchema: z.ZodType<A>;
  stake: (bet: B) => number;
  start: (bet: B, draws: Draws) => S;
  /** Mise supplémentaire engagée par l'action (0 si aucune). */
  extraStake: (state: S, action: A) => number;
  /** Applique l'action (modifie l'état) ; lève une erreur si elle est impossible. */
  act: (state: S, action: A) => void;
  steps: (state: S) => number;
  done: (state: S) => boolean;
  payout: (state: S) => number;
  view: (state: S) => V;
  /** Termine une manche abandonnée sans rien miser de plus (rester, encaisser…). */
  autoFinish: (state: S) => void;
  /**
   * Attente (ms) avant d'appliquer l'action, hors transaction : un jeu en temps réel (crash) fait patienter la
   * requête « attendre la fin » jusqu'à l'instant connu du serveur seul. Plafonnée à `MAX_ACT_DELAY_MS`.
   */
  delay?: (state: S, action: A) => number;
}

/** Attente maximale d'une action ; au-delà, le client renvoie sa requête. */
export const MAX_ACT_DELAY_MS = 20_000;

/** Manche en plusieurs décisions inactive depuis ce délai : terminée automatiquement. */
export const STEP_IDLE_MS = 30 * 60_000;

interface StepStored<B, S> {
  bet: B;
  fair: FairRef & { seedId: number };
  game: S;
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
  private readonly stepGames = new Map<string, StepGame<unknown, unknown, unknown, unknown>>();

  constructor(
    private readonly db: Db,
    private readonly users: UserService,
    private readonly wallet: WalletService,
    private readonly fair: FairService,
  ) {}

  register<B, O>(game: OneShotGame<B, O>): void {
    this.oneShot.set(game.id, game as OneShotGame<unknown, unknown>);
  }

  /**
   * Jeu en plusieurs décisions. Une manche abandonnée est terminée au bout de STEP_IDLE_MS (sans nouvelle mise) ;
   * au redémarrage du serveur, les manches récentes restent ouvertes.
   */
  registerStep<B, S, A, V>(game: StepGame<B, S, A, V>): void {
    const g = game as StepGame<unknown, unknown, unknown, unknown>;
    this.stepGames.set(game.id, g);
    this.wallet.registerRecovery(game.id, async (round, tx) => {
      if (Date.now() - round.updated_at.getTime() < STEP_IDLE_MS) return 'keep';
      const stored = round.state as StepStored<unknown, unknown>;
      g.autoFinish(stored.game);
      const payout = g.payout(stored.game);
      await this.recordPlay(tx, round.user_id!, round.id, game.id, round.stake, payout);
      return { payout, state: stored };
    });
  }

  isStep(id: string): boolean {
    return this.stepGames.has(id);
  }

  private stepGame(id: string): StepGame<unknown, unknown, unknown, unknown> {
    const g = this.stepGames.get(id);
    if (!g || !gameById(id)) throw new AppError(404, 'jeu inconnu', 'no_game');
    return g;
  }

  private recordPlay(
    tx: pg.PoolClient,
    userId: string,
    roundId: number,
    game: string,
    stake: number,
    payout: number,
  ): Promise<void> {
    return recordPlay(tx, userId, roundId, game, stake, payout);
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
      await this.recordPlay(tx, userId, round.id, gameId, stake, payout);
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
      const used = await this.useTraining(tx, userId, g.id);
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
        trainingLeft: TRAINING_GAMES - used,
      };
    });
  }

  // ---------- Jeux en plusieurs décisions ----------

  private stepResponse(
    g: StepGame<unknown, unknown, unknown, unknown>,
    roundId: number | null,
    stake: number,
    state: unknown,
    balance: number,
    fair: FairRef | null,
    extra: Partial<StepResponse<unknown>> = {},
  ): StepResponse<unknown> {
    const done = g.done(state);
    return {
      roundId,
      stake,
      payout: done ? g.payout(state) : null,
      done,
      view: g.view(state),
      balance,
      fair: fair && publicFair(fair),
      ...extra,
    };
  }

  /** Ouvre une manche (mise débitée, tout le hasard tiré). Une seule manche ouverte par jeu et par joueur. */
  async start(userId: string, gameId: string, raw: unknown): Promise<StepResponse<unknown>> {
    const g = this.stepGame(gameId);
    const req = playRequestSchema.parse(raw);
    const bet = g.schema.parse(req.bet);
    const stake = g.stake(bet);
    const max = gameById(gameId)!.maxBet!;
    if (stake > max)
      throw new AppError(400, `mise maximale : ${max.toLocaleString('fr-FR')} jetons`, 'max_bet');
    if (req.training) return this.startTraining(userId, g, bet, stake);
    return inTx(this.db, async (tx) => {
      await this.users.assertCanPlay(userId, tx);
      const idemKey = `${userId}:${gameId}:${req.requestId}`;
      // Deux ouvertures simultanées ne passent pas toutes les deux le contrôle ci-dessous.
      await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`${userId}:${gameId}`]);
      const open = await tx.query<{ id: number; idem_key: string }>(
        `SELECT id, idem_key FROM rounds WHERE user_id = $1 AND game = $2 AND status = 'open' LIMIT 1`,
        [userId, gameId],
      );
      if (open.rows[0] && open.rows[0].idem_key !== idemKey)
        throw new AppError(409, 'termine d’abord ta partie en cours', 'round_in_progress');
      const { round, replayed } = await this.wallet.rounds.open(tx, {
        userId,
        game: gameId,
        stake,
        idemKey,
        state: { bet },
      });
      if (replayed) {
        const r = await this.wallet.rounds.get<StepStored<unknown, unknown>>(tx, { id: round.id });
        return this.stepResponse(
          g,
          round.id,
          r!.stake,
          r!.state.game,
          await this.wallet.balance(userId, tx),
          r!.state.fair,
          { replayed: true },
        );
      }
      const draw = await this.fair.next(tx, userId);
      const state = g.start(bet, draw.draws);
      const fair = {
        seedId: draw.seedId,
        serverHash: draw.serverHash,
        clientSeed: draw.clientSeed,
        nonce: draw.nonce,
      };
      await this.users.touchPlay(userId, tx);
      return this.saveStep(tx, g, userId, round.id, stake, { bet, fair, game: state });
    });
  }

  /** Enregistre l'état ; règle la manche si elle est finie. */
  private async saveStep(
    tx: pg.PoolClient,
    g: StepGame<unknown, unknown, unknown, unknown>,
    userId: string,
    roundId: number,
    stake: number,
    stored: StepStored<unknown, unknown>,
  ): Promise<StepResponse<unknown>> {
    if (g.done(stored.game)) {
      const payout = g.payout(stored.game);
      await this.wallet.rounds.settle(tx, roundId, payout, stored);
      await this.recordPlay(tx, userId, roundId, g.id, stake, payout);
    } else await this.wallet.rounds.saveState(tx, roundId, stored);
    return this.stepResponse(
      g,
      roundId,
      stake,
      stored.game,
      await this.wallet.balance(userId, tx),
      stored.fair,
    );
  }

  /** Une décision dans la manche ouverte. */
  async act(userId: string, gameId: string, raw: unknown): Promise<StepResponse<unknown>> {
    const g = this.stepGame(gameId);
    const req = actRequestSchema.parse(raw);
    const action = g.actionSchema.parse(req.action);
    if (g.delay) await this.waitBeforeAct(g, userId, req.training ? null : req.roundId, action);
    if (req.training) return this.actTraining(userId, g, req.step, action);
    if (req.roundId === null) throw new AppError(400, 'manche manquante', 'no_round');
    const roundId = req.roundId;
    return inTx(this.db, async (tx) => {
      const r = await this.wallet.rounds.get<StepStored<unknown, unknown>>(
        tx,
        { id: roundId },
        true,
      );
      if (!r || r.user_id !== userId || r.game !== gameId)
        throw new AppError(404, 'manche introuvable', 'no_round');
      const steps = g.steps(r.state.game);
      // Décision déjà jouée (requête rejouée) : l'état actuel, sans rien refaire.
      if (req.step < steps || r.status !== 'open')
        return this.stepResponse(
          g,
          r.id,
          r.stake,
          r.state.game,
          await this.wallet.balance(userId, tx),
          r.state.fair,
          { replayed: true },
        );
      if (req.step > steps) throw new AppError(409, 'décision hors séquence', 'bad_step');
      const extra = this.legalExtra(g, r.state.game, action);
      if (extra > 0) {
        // Finir sa main reste possible pendant une pause ; remiser, non.
        const block = (await this.users.responsible(userId))?.block;
        if (block) throw new AppError(403, PLAY_BLOCK_MESSAGES[block], block);
        await this.wallet.rounds.addStake(tx, r, extra, `step${steps}`);
      }
      g.act(r.state.game, action);
      await this.users.touchPlay(userId, tx);
      return this.saveStep(tx, g, userId, r.id, r.stake, r.state);
    });
  }

  /** Attente demandée par le jeu (lecture seule de l'état, aucun verrou tenu pendant l'attente). */
  private async waitBeforeAct(
    g: StepGame<unknown, unknown, unknown, unknown>,
    userId: string,
    roundId: number | null,
    action: unknown,
  ): Promise<void> {
    let state: unknown;
    if (roundId === null) {
      const { rows } = await this.db.query<{ state: { game: unknown } }>(
        'SELECT state FROM training_rounds WHERE user_id = $1 AND game = $2',
        [userId, g.id],
      );
      state = rows[0]?.state.game;
    } else {
      const r = await this.wallet.rounds.get<StepStored<unknown, unknown>>(this.db, {
        id: roundId,
      });
      if (r && r.user_id === userId && r.status === 'open') state = r.state.game;
    }
    if (state === undefined) return;
    const ms = Math.min(g.delay!(state, action), MAX_ACT_DELAY_MS);
    if (ms > 0) await new Promise((resolve) => setTimeout(resolve, ms));
  }

  /** Mise supplémentaire d'une action, ou 400 si l'action est impossible. */
  private legalExtra(
    g: StepGame<unknown, unknown, unknown, unknown>,
    state: unknown,
    action: unknown,
  ): number {
    try {
      const probe = structuredClone(state);
      g.act(probe, action);
    } catch {
      throw new AppError(400, 'action impossible maintenant', 'illegal_action');
    }
    return g.extraStake(state, action);
  }

  /** Manche ouverte du joueur pour ce jeu (reprise après rechargement), réelle ou d'entraînement. */
  async current(userId: string, gameId: string): Promise<StepResponse<unknown> | null> {
    const g = this.stepGame(gameId);
    const { rows } = await this.db.query<{ id: number }>(
      `SELECT id FROM rounds WHERE user_id = $1 AND game = $2 AND status = 'open' ORDER BY id LIMIT 1`,
      [userId, gameId],
    );
    if (rows[0]) {
      const r = await this.wallet.rounds.get<StepStored<unknown, unknown>>(this.db, {
        id: rows[0].id,
      });
      return this.stepResponse(
        g,
        r!.id,
        r!.stake,
        r!.state.game,
        await this.wallet.balance(userId),
        r!.state.fair,
      );
    }
    const t = await this.db.query<{ state: { stake: number; game: unknown } }>(
      'SELECT state FROM training_rounds WHERE user_id = $1 AND game = $2',
      [userId, gameId],
    );
    if (!t.rows[0]) return null;
    return this.stepResponse(
      g,
      null,
      t.rows[0].state.stake,
      t.rows[0].state.game,
      await this.wallet.balance(userId),
      null,
      { trainingLeft: await this.trainingLeft(userId, gameId) },
    );
  }

  private async startTraining(
    userId: string,
    g: StepGame<unknown, unknown, unknown, unknown>,
    bet: unknown,
    stake: number,
  ): Promise<StepResponse<unknown>> {
    return inTx(this.db, async (tx) => {
      await this.users.assertCanPlay(userId, tx);
      await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`${userId}:${g.id}:t`]);
      const busy = await tx.query(
        'SELECT 1 FROM training_rounds WHERE user_id = $1 AND game = $2',
        [userId, g.id],
      );
      if (busy.rowCount)
        throw new AppError(409, 'termine d’abord ta partie en cours', 'round_in_progress');
      const used = await this.useTraining(tx, userId, g.id);
      const state = g.start(bet, fairDraws(randomBytes(32).toString('hex'), 'training', 0));
      return this.saveTraining(tx, g, userId, stake, state, TRAINING_GAMES - used);
    });
  }

  private async actTraining(
    userId: string,
    g: StepGame<unknown, unknown, unknown, unknown>,
    step: number,
    action: unknown,
  ): Promise<StepResponse<unknown>> {
    return inTx(this.db, async (tx) => {
      const { rows } = await tx.query<{ state: { stake: number; game: unknown } }>(
        'SELECT state FROM training_rounds WHERE user_id = $1 AND game = $2 FOR UPDATE',
        [userId, g.id],
      );
      if (!rows[0]) throw new AppError(404, 'manche introuvable', 'no_round');
      const { stake, game } = rows[0].state;
      const left = await this.trainingLeft(userId, g.id, tx);
      if (step !== g.steps(game)) throw new AppError(409, 'décision hors séquence', 'bad_step');
      const extra = this.legalExtra(g, game, action);
      g.act(game, action);
      return this.saveTraining(tx, g, userId, stake + extra, game, left);
    });
  }

  private async saveTraining(
    tx: pg.PoolClient,
    g: StepGame<unknown, unknown, unknown, unknown>,
    userId: string,
    stake: number,
    state: unknown,
    left: number,
  ): Promise<StepResponse<unknown>> {
    if (g.done(state))
      await tx.query('DELETE FROM training_rounds WHERE user_id = $1 AND game = $2', [
        userId,
        g.id,
      ]);
    else
      await tx.query(
        `INSERT INTO training_rounds (user_id, game, state) VALUES ($1, $2, $3)
         ON CONFLICT (user_id, game) DO UPDATE SET state = $3, updated_at = now()`,
        [userId, g.id, { stake, game: state }],
      );
    await this.users.touchPlay(userId, tx);
    return this.stepResponse(g, null, stake, state, await this.wallet.balance(userId, tx), null, {
      trainingLeft: left,
    });
  }

  /** Consomme une partie d'entraînement ; renvoie le nombre utilisé. */
  /** Consomme une partie d'entraînement (409 si épuisées) ; renvoie le nombre utilisé. */
  async useTraining(tx: pg.PoolClient, userId: string, game: string): Promise<number> {
    const { rows } = await tx.query<{ used: number }>(
      `INSERT INTO training_counts (user_id, game, used) VALUES ($1, $2, 1)
       ON CONFLICT (user_id, game) DO UPDATE SET used = training_counts.used + 1
         WHERE training_counts.used < $3
       RETURNING used`,
      [userId, game, TRAINING_GAMES],
    );
    if (!rows[0])
      throw new AppError(409, 'parties d’entraînement épuisées pour ce jeu', 'training_done');
    return rows[0].used;
  }

  async trainingLeft(
    userId: string,
    gameId: string,
    q: Pick<pg.PoolClient, 'query'> = this.db,
  ): Promise<number> {
    const { rows } = await q.query<{ used: number }>(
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

/** Statistiques : une partie réglée (classements, résultats). */
export async function recordPlay(
  tx: pg.PoolClient,
  userId: string,
  roundId: number,
  game: string,
  stake: number,
  payout: number,
): Promise<void> {
  await tx.query(
    'INSERT INTO plays (user_id, round_id, game, stake, payout) VALUES ($1, $2, $3, $4, $5)',
    [userId, roundId, game, stake, payout],
  );
}
