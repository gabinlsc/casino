import type pg from 'pg';
import {
  ROULETTE_LIVE,
  ROULETTE_LIVE_BET_MS,
  ROULETTE_LIVE_RESULT_MS,
  ROULETTE_LIVE_SPIN_MS,
  gameById,
  liveRouletteBetSchema,
  normalizeRouletteBet,
  roulettePayout,
  rouletteStake,
  roundDraws,
  spinRoulette,
  type LiveRouletteMine,
  type LiveRoulettePhase,
  type LiveRouletteView,
  type RouletteBet,
} from '@casino/shared';
import type { Db } from '../db/pool';
import type { Commit, FairService } from '../fair/service';
import { recordPlay, type GameEngine } from '../games/engine';
import { AppError } from '../http-error';
import { inTx, type UserService } from '../users/service';
import type { WalletService } from '../wallet/service';

/** Diffusion vers un salon Socket.IO (`table:…` ou `user:…`) ; branchée par le hub temps réel. */
export type Emit = (room: string, event: string, payload: unknown) => void;

interface BetState {
  commit: number;
  bet: RouletteBet;
  number?: number;
}

const lockKey = (commit: number) => `live:${ROULETTE_LIVE}:${commit}`;
const HISTORY = 20;

/**
 * Roulette en direct : une seule table, une bille toutes les ~34 s pour tout le monde.
 *
 *   mises (20 s) → tirage et règlement de TOUTES les mises en une transaction → la bille tourne (9 s) → résultat (5 s)
 *
 * La graine de chaque manche est engagée (empreinte publiée) à l'ouverture des mises et révélée au tirage ; le tirage
 * se recalcule sur /verifier avec le numéro de manche. L'état de la table vit en mémoire (un seul processus) ; les
 * jetons, eux, vivent dans le grand livre : au redémarrage, les mises d'une manche non tirée sont remboursées.
 *
 * Fermeture des mises sans course : chaque mise prend un verrou consultatif PARTAGÉ sur la manche et vérifie que la
 * table accepte encore les mises ; le tirage refuse d'abord les nouvelles mises puis prend le verrou EXCLUSIF, qui
 * attend la fin des mises en cours. Aucune mise ne peut donc arriver après le règlement.
 */
export class LiveRoulette {
  emit: Emit = () => {};
  private phase: LiveRoulettePhase = 'betting';
  private commit: Commit | null = null;
  private accepting = false;
  private endsAt = 0;
  private number: number | null = null;
  private history: number[] = [];
  private previous: LiveRouletteView['previous'] = null;
  /** Mises réelles de la manche, par joueur (affichage public). */
  private players = new Map<string, { name: string; total: number }>();
  /** Mises d'entraînement de la manche (jamais dans le grand livre). */
  private training = new Map<string, RouletteBet>();
  private busy = false;
  private started = false;
  /** Horloge (remplaçable dans les tests). */
  clock: () => number = Date.now;

  constructor(
    private readonly db: Db,
    private readonly users: UserService,
    private readonly wallet: WalletService,
    private readonly fair: FairService,
    private readonly games: GameEngine,
  ) {}

  /** Démarrage : graines des manches interrompues révélées, historique rechargé, première manche ouverte. */
  async start(): Promise<void> {
    const { rows } = await this.db.query<{ id: number; server_seed: string }>(
      `SELECT id, server_seed FROM fair_commits WHERE game = $1 AND server_seed IS NOT NULL AND NOT voided
       ORDER BY id DESC LIMIT $2`,
      [ROULETTE_LIVE, HISTORY],
    );
    this.history = rows.map((r) => spinRoulette(roundDraws(r.server_seed, ROULETTE_LIVE, r.id)));
    const last = rows[0];
    this.previous = last
      ? { round: last.id, number: this.history[0]!, serverSeed: last.server_seed }
      : null;
    // Manches interrompues (arrêt avant le tirage) : leurs mises ont été remboursées au démarrage ; leur graine est
    // publiée, mais leur numéro n'entre pas dans l'historique (la bille n'a pas été lancée).
    const pending = await this.db.query<{ id: number }>(
      `SELECT id FROM fair_commits WHERE game = $1 AND server_seed IS NULL`,
      [ROULETTE_LIVE],
    );
    for (const { id } of pending.rows) {
      await this.db.query('UPDATE fair_commits SET voided = true WHERE id = $1', [id]);
      await this.fair.reveal(id);
    }
    this.started = true;
    await this.open(this.clock());
  }

  /** Horloge de la table (appelée régulièrement) : avance d'une phase quand son délai est écoulé. */
  async tick(now = this.clock()): Promise<void> {
    if (!this.started || this.busy) return;
    this.busy = true;
    try {
      if (!this.commit) await this.open(now);
      else if (this.phase === 'betting' && now >= this.endsAt) await this.spin(now);
      else if (this.phase === 'spinning' && this.number === null) await this.spin(now);
      else if (this.phase === 'spinning' && now >= this.endsAt) await this.open(now);
    } finally {
      this.busy = false;
    }
  }

  view(now = this.clock()): LiveRouletteView {
    return {
      table: ROULETTE_LIVE,
      phase: this.phase,
      round: this.commit?.id ?? 0,
      serverHash: this.commit?.serverHash ?? '',
      endsAt: this.endsAt,
      serverNow: now,
      number: this.number,
      history: this.history,
      previous: this.previous,
      players: [...this.players.values()].sort((a, b) => b.total - a.total),
    };
  }

  /** Mises du joueur dans la manche en cours (réelles ou d'entraînement). */
  async mine(userId: string): Promise<LiveRouletteMine | null> {
    if (!this.commit) return null;
    const t = this.training.get(userId);
    if (t)
      return this.mineOf(t, true, this.number === null ? null : roulettePayout(t, this.number));
    const { rows } = await this.db.query<{ state: BetState; payout: number | null }>(
      `SELECT state, payout FROM rounds WHERE user_id = $1 AND game = $2 AND (state->>'commit')::bigint = $3
       AND status <> 'refunded'`,
      [userId, ROULETTE_LIVE, this.commit.id],
    );
    if (!rows.length) return null;
    const bets = normalizeRouletteBet({ bets: rows.flatMap((r) => r.state.bet.bets) });
    const settled = rows.every((r) => r.payout !== null);
    return this.mineOf(
      bets,
      false,
      settled ? rows.reduce((s, r) => s + Number(r.payout), 0) : null,
    );
  }

  private mineOf(bet: RouletteBet, training: boolean, payout: number | null): LiveRouletteMine {
    return {
      round: this.commit!.id,
      stake: rouletteStake(bet),
      payout,
      bets: bet.bets,
      training,
    };
  }

  /** Une mise (s'ajoute aux précédentes du joueur dans la manche). */
  async bet(
    userId: string,
    raw: unknown,
    now = this.clock(),
  ): Promise<{ mine: LiveRouletteMine; balance: number; trainingLeft?: number }> {
    const req = liveRouletteBetSchema.parse(raw);
    const bet = normalizeRouletteBet(req.bet);
    const stake = rouletteStake(bet);
    const user = await this.users.get(userId);
    if (!user) throw new AppError(401, 'connexion requise', 'unauthorized');
    if (user.kind !== 'profile')
      throw new AppError(
        403,
        'les tables en direct sont réservées aux profils glsc.fr',
        'profile_only',
      );
    const max = gameById(ROULETTE_LIVE)!.maxBet!;
    const closed = () => new AppError(409, 'les mises sont fermées pour ce tour', 'betting_closed');
    if (!this.commit || req.round !== this.commit.id) throw closed();

    if (req.training) {
      if (!this.accepting || now >= this.endsAt) throw closed();
      if (stake > max)
        throw new AppError(400, `mise maximale : ${max.toLocaleString('fr-FR')} jetons`, 'max_bet');
      if (this.training.has(userId))
        throw new AppError(409, 'une mise d’entraînement par tour', 'training_placed');
      const used = await inTx(this.db, async (tx) => {
        await this.users.assertCanPlay(userId, tx);
        return this.games.useTraining(tx, userId, ROULETTE_LIVE);
      });
      this.training.set(userId, bet);
      return {
        mine: this.mineOf(bet, true, null),
        balance: await this.wallet.balance(userId),
        trainingLeft: 5 - used,
      };
    }
    if (this.training.has(userId))
      throw new AppError(409, 'tu joues ce tour en entraînement', 'training_placed');

    const commit = this.commit;
    const balance = await inTx(this.db, async (tx) => {
      await this.users.assertCanPlay(userId, tx);
      await tx.query('SELECT pg_advisory_xact_lock_shared(hashtext($1))', [lockKey(commit.id)]);
      // Après le verrou partagé : si le tirage a commencé, il a fermé les mises avant de prendre le verrou exclusif.
      if (!this.accepting || this.commit?.id !== commit.id || this.clock() >= this.endsAt)
        throw closed();
      await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`${userId}:${ROULETTE_LIVE}`]);
      const { rows } = await tx.query<{ total: string | null }>(
        `SELECT sum(stake) AS total FROM rounds WHERE user_id = $1 AND game = $2 AND status = 'open'
         AND (state->>'commit')::bigint = $3`,
        [userId, ROULETTE_LIVE, commit.id],
      );
      if (Number(rows[0]?.total ?? 0) + stake > max)
        throw new AppError(
          400,
          `mise maximale par tour : ${max.toLocaleString('fr-FR')} jetons`,
          'max_bet',
        );
      const { replayed } = await this.wallet.rounds.open<BetState>(tx, {
        userId,
        game: ROULETTE_LIVE,
        stake,
        idemKey: `${userId}:${ROULETTE_LIVE}:${req.requestId}`,
        state: { commit: commit.id, bet },
      });
      if (!replayed) await this.users.touchPlay(userId, tx);
      return this.wallet.balance(userId, tx);
    });
    const p = this.players.get(userId) ?? { name: user.display_name, total: 0 };
    // Total à jour depuis la base (une requête rejouée ne compte pas deux fois).
    const mine = (await this.mine(userId))!;
    p.total = mine.stake;
    this.players.set(userId, p);
    this.emit(`table:${ROULETTE_LIVE}`, 'roulette:players', this.view(now).players);
    return { mine, balance };
  }

  /** Ouvre une manche : graine engagée, mises acceptées. */
  private async open(now: number): Promise<void> {
    const commit = await this.fair.commit(ROULETTE_LIVE);
    this.commit = commit;
    this.phase = 'betting';
    this.number = null;
    this.players.clear();
    this.training.clear();
    this.endsAt = now + ROULETTE_LIVE_BET_MS;
    this.accepting = true;
    this.emit(`table:${ROULETTE_LIVE}`, 'roulette:state', this.view(now));
  }

  /**
   * Ferme les mises, tire et règle toutes les mises de la manche en une transaction, révèle la graine. En cas
   * d'échec (base indisponible), recommencé au tour d'horloge suivant : le tirage, déterministe, sera le même.
   */
  private async spin(now: number): Promise<void> {
    const commit = this.commit!;
    this.accepting = false;
    this.phase = 'spinning';
    const settled = await inTx(this.db, async (tx) => {
      await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))', [lockKey(commit.id)]);
      const n = spinRoulette(await this.fair.drawsFor(commit, tx));
      const { rows } = await tx.query<{
        id: number;
        user_id: string;
        stake: string;
        state: BetState;
      }>(
        `SELECT id, user_id, stake, state FROM rounds WHERE game = $1 AND status = 'open'
         AND (state->>'commit')::bigint = $2 ORDER BY id FOR UPDATE`,
        [ROULETTE_LIVE, commit.id],
      );
      const byUser = new Map<string, number>();
      for (const r of rows) {
        const payout = roulettePayout(r.state.bet, n);
        await this.wallet.rounds.settle(tx, r.id, payout, { ...r.state, number: n });
        await recordPlay(tx, r.user_id, r.id, ROULETTE_LIVE, Number(r.stake), payout);
        byUser.set(r.user_id, (byUser.get(r.user_id) ?? 0) + payout);
      }
      const seed = await this.fair.reveal(commit.id, tx);
      return { n, seed, byUser, balances: await this.balances(tx, [...byUser.keys()]) };
    });
    this.number = settled.n;
    this.history = [settled.n, ...this.history].slice(0, HISTORY);
    this.previous = { round: commit.id, number: settled.n, serverSeed: settled.seed };
    this.endsAt = now + ROULETTE_LIVE_SPIN_MS + ROULETTE_LIVE_RESULT_MS;
    this.emit(`table:${ROULETTE_LIVE}`, 'roulette:state', this.view(now));
    // Chaque joueur reçoit son gain et son nouveau solde (affichés quand la bille s'arrête).
    for (const [userId, payout] of settled.byUser)
      this.emit(`user:${userId}`, 'roulette:settled', {
        round: commit.id,
        payout,
        balance: settled.balances.get(userId),
      });
    for (const [userId, bet] of this.training)
      this.emit(`user:${userId}`, 'roulette:settled', {
        round: commit.id,
        payout: roulettePayout(bet, settled.n),
        training: true,
      });
  }

  private async balances(tx: pg.PoolClient, ids: string[]): Promise<Map<string, number>> {
    const m = new Map<string, number>();
    if (!ids.length) return m;
    const { rows } = await tx.query<{ user_id: string; balance: string }>(
      `SELECT user_id, balance FROM ledger_accounts WHERE kind = 'player' AND user_id = ANY($1::uuid[])`,
      [ids],
    );
    for (const r of rows) m.set(r.user_id, Number(r.balance));
    return m;
  }
}
