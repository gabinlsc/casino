import {
  BJL_BET_MS,
  BJL_RESULT_MS,
  BJL_SEATS,
  BJL_TURN_MS,
  BJ_DECKS,
  BLACKJACK_LIVE,
  BjIllegal,
  bjlAct,
  bjlDeal,
  bjlExtraStake,
  bjlLegal,
  bjlPayout,
  bjlRoundView,
  bjlStaked,
  gameById,
  liveBjActSchema,
  liveBjSitSchema,
  shuffledShoe,
  type BjAction,
  type BjlRound,
  type LiveBjMine,
  type LiveBjPhase,
  type LiveBlackjackView,
} from '@casino/shared';
import type { Db } from '../db/pool';
import type { Commit, FairService } from '../fair/service';
import { recordPlay, type GameEngine } from '../games/engine';
import { AppError } from '../http-error';
import { inTx, type UserService } from '../users/service';
import type { WalletService } from '../wallet/service';
import { playerBalances, voidPending } from './balances';
import type { Emit } from './roulette';

interface SeatBet {
  userId: string;
  name: string;
  amount: number;
  training: boolean;
  /** Manche du grand livre (null à l'entraînement). */
  roundId: number | null;
}

const TABLE = `table:${BLACKJACK_LIVE}`;

/**
 * Blackjack en direct : 5 places face à la banque.
 *
 *   mises (15 s ; prolongées tant que personne ne s'assoit) → donne → chaque place joue à son tour (15 s par décision,
 *   sinon la main reste) → la banque joue, tout est réglé en une transaction → résultat (6 s) → nouvelle manche
 *
 * Toutes les opérations de la table (s'asseoir, décider, horloge) passent l'une après l'autre dans une file : l'état
 * en mémoire n'est jamais modifié par deux requêtes à la fois. Les jetons vivent dans le grand livre : mise à
 * l'assise, mise supplémentaire au moment de doubler ou séparer (refusée si le solde ne suffit pas), règlement à la
 * fin. Au redémarrage, les manches ouvertes sont remboursées et la manche interrompue est marquée annulée.
 */
export class LiveBlackjack {
  emit: Emit = () => {};
  clock: () => number = Date.now;
  private phase: LiveBjPhase = 'betting';
  private commit: Commit | null = null;
  private endsAt = 0;
  private bets: (SeatBet | null)[] = Array<SeatBet | null>(BJL_SEATS).fill(null);
  private round: BjlRound | null = null;
  private previous: LiveBlackjackView['previous'] = null;
  private started = false;
  private queue: Promise<unknown> = Promise.resolve();
  private ticking = false;

  constructor(
    private readonly db: Db,
    private readonly users: UserService,
    private readonly wallet: WalletService,
    private readonly fair: FairService,
    private readonly games: GameEngine,
  ) {}

  /** File d'attente de la table : une opération à la fois. */
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn);
    this.queue = run.catch(() => undefined);
    return run;
  }

  async start(): Promise<void> {
    await voidPending(this.db, (id) => this.fair.reveal(id), BLACKJACK_LIVE);
    const { rows } = await this.db.query<{ id: number; server_seed: string }>(
      `SELECT id, server_seed FROM fair_commits WHERE game = $1 AND server_seed IS NOT NULL AND NOT voided
       ORDER BY id DESC LIMIT 1`,
      [BLACKJACK_LIVE],
    );
    this.previous = rows[0] ? { round: rows[0].id, serverSeed: rows[0].server_seed } : null;
    this.started = true;
    await this.serial(() => this.open(this.clock()));
  }

  async tick(now = this.clock()): Promise<void> {
    if (!this.started || this.ticking) return;
    this.ticking = true;
    try {
      await this.serial(async () => {
        if (!this.commit) return this.open(now);
        if (this.phase === 'betting' && now >= this.endsAt) {
          if (this.bets.some(Boolean)) return this.deal(now);
          // Personne à table : les mises restent ouvertes (même graine engagée).
          this.endsAt = now + BJL_BET_MS;
          return this.broadcast(now);
        }
        if (this.phase === 'playing' && this.round?.phase === 'done') return this.settle(now);
        if (this.phase === 'playing' && now >= this.endsAt && this.round?.turn != null)
          return this.decide(this.round.turn, 'stand', now);
        if (this.phase === 'done' && now >= this.endsAt) return this.open(now);
      });
    } finally {
      this.ticking = false;
    }
  }

  view(now = this.clock()): LiveBlackjackView {
    const r = this.round;
    return {
      table: BLACKJACK_LIVE,
      phase: this.phase,
      round: this.commit?.id ?? 0,
      serverHash: this.commit?.serverHash ?? '',
      endsAt: this.endsAt,
      serverNow: now,
      ...(r
        ? bjlRoundView(r)
        : {
            seats: this.bets.map((b) =>
              b
                ? {
                    name: b.name,
                    training: b.training,
                    bet: b.amount,
                    hands: [],
                    active: 0,
                    done: false,
                    steps: 0,
                  }
                : null,
            ),
            turn: null,
            legal: [],
            dealer: [],
            dealerTotal: null,
          }),
      previous: this.previous,
    };
  }

  mine(userId: string): Promise<LiveBjMine | null> {
    const seat = this.bets.findIndex((b) => b?.userId === userId);
    return Promise.resolve(
      seat < 0 || !this.commit
        ? null
        : { round: this.commit.id, seat, training: this.bets[seat]!.training },
    );
  }

  /** S'asseoir à une place libre avec une mise (pendant les mises). */
  sit(
    userId: string,
    raw: unknown,
  ): Promise<{ mine: LiveBjMine; balance: number; trainingLeft?: number }> {
    const req = liveBjSitSchema.parse(raw);
    return this.serial(async () => {
      const now = this.clock();
      const user = await this.users.get(userId);
      if (!user) throw new AppError(401, 'connexion requise', 'unauthorized');
      if (user.kind !== 'profile')
        throw new AppError(
          403,
          'les tables en direct sont réservées aux profils glsc.fr',
          'profile_only',
        );
      const commit = this.commit;
      if (!commit || req.round !== commit.id || this.phase !== 'betting' || now >= this.endsAt)
        throw new AppError(409, 'les mises sont fermées pour cette manche', 'betting_closed');
      const mineNow = this.bets.findIndex((b) => b?.userId === userId);
      const max = gameById(BLACKJACK_LIVE)!.maxBet!;
      if (req.amount > max)
        throw new AppError(400, `mise maximale : ${max.toLocaleString('fr-FR')} jetons`, 'max_bet');

      if (req.training) {
        if (mineNow >= 0) throw new AppError(409, 'tu as déjà une place', 'already_seated');
        if (this.bets[req.seat]) throw new AppError(409, 'place déjà prise', 'seat_taken');
        const used = await inTx(this.db, async (tx) => {
          await this.users.assertCanPlay(userId, tx);
          return this.games.useTraining(tx, userId, BLACKJACK_LIVE);
        });
        this.bets[req.seat] = {
          userId,
          name: user.display_name,
          amount: req.amount,
          training: true,
          roundId: null,
        };
        this.broadcast(now);
        return {
          mine: { round: commit.id, seat: req.seat, training: true },
          balance: await this.wallet.balance(userId),
          trainingLeft: 5 - used,
        };
      }

      const idemKey = `${userId}:${BLACKJACK_LIVE}:${req.requestId}`;
      const { roundId, replayed, balance } = await inTx(this.db, async (tx) => {
        await this.users.assertCanPlay(userId, tx);
        const prev = await this.wallet.rounds.get(tx, { idemKey });
        if (!prev) {
          // Nouvelle mise : la place doit être libre et le joueur pas encore assis.
          if (mineNow >= 0) throw new AppError(409, 'tu as déjà une place', 'already_seated');
          if (this.bets[req.seat]) throw new AppError(409, 'place déjà prise', 'seat_taken');
        }
        const opened = await this.wallet.rounds.open(tx, {
          userId,
          game: BLACKJACK_LIVE,
          stake: req.amount,
          idemKey,
          state: { commit: commit.id, seat: req.seat },
        });
        if (!opened.replayed) await this.users.touchPlay(userId, tx);
        return {
          roundId: opened.round.id,
          replayed: opened.replayed,
          balance: await this.wallet.balance(userId, tx),
        };
      });
      if (replayed) {
        // Requête rejouée (réponse perdue) : la place est déjà la sienne.
        if (mineNow < 0)
          throw new AppError(409, 'cette mise appartient à une autre manche', 'stale');
        return { mine: { round: commit.id, seat: mineNow, training: false }, balance };
      }
      this.bets[req.seat] = {
        userId,
        name: user.display_name,
        amount: req.amount,
        training: false,
        roundId,
      };
      this.broadcast(now);
      return { mine: { round: commit.id, seat: req.seat, training: false }, balance };
    });
  }

  /** Une décision du joueur assis à `seat`, quand c'est son tour. */
  act(userId: string, raw: unknown): Promise<{ view: LiveBlackjackView; balance: number }> {
    const req = liveBjActSchema.parse(raw);
    return this.serial(async () => {
      const now = this.clock();
      const bet = this.bets[req.seat];
      if (!this.commit || req.round !== this.commit.id || !this.round)
        throw new AppError(409, 'cette manche est terminée', 'stale');
      if (bet?.userId !== userId) throw new AppError(403, 'ce n’est pas ta place', 'not_your_seat');
      const seat = this.round.seats[req.seat]!;
      // Décision déjà jouée (requête renvoyée) : rien ne change.
      if (req.step < seat.steps)
        return { view: this.view(now), balance: await this.wallet.balance(userId) };
      if (req.step > seat.steps || !bjlLegal(this.round, req.seat).includes(req.action))
        throw new AppError(409, 'action impossible maintenant', 'illegal_action');
      await this.decide(req.seat, req.action, now);
      return { view: this.view(now), balance: await this.wallet.balance(userId) };
    });
  }

  /** Applique une décision (joueur, ou « rester » quand son temps est écoulé). Dans la file de la table. */
  private async decide(seatNo: number, action: BjAction, now: number): Promise<void> {
    const r = this.round!;
    const bet = this.bets[seatNo]!;
    const extra = bjlExtraStake(r, seatNo, action);
    if (extra > 0 && bet.roundId !== null) {
      const roundId = bet.roundId;
      const step = r.seats[seatNo]!.steps;
      await inTx(this.db, async (tx) => {
        const round = await this.wallet.rounds.get(tx, { id: roundId }, true);
        if (!round || round.status !== 'open') throw new AppError(409, 'manche close', 'stale');
        await this.wallet.rounds.addStake(tx, round, extra, `${roundId}:${step}`);
      });
    }
    try {
      bjlAct(r, seatNo, action);
    } catch (err) {
      if (err instanceof BjIllegal)
        throw new AppError(409, 'action impossible maintenant', 'illegal_action');
      throw err;
    }
    if (r.phase === 'done') return this.settle(now);
    this.endsAt = now + BJL_TURN_MS;
    this.broadcast(now);
  }

  private async open(now: number): Promise<void> {
    this.commit = await this.fair.commit(BLACKJACK_LIVE);
    this.phase = 'betting';
    this.round = null;
    this.bets = Array<SeatBet | null>(BJL_SEATS).fill(null);
    this.endsAt = now + BJL_BET_MS;
    this.broadcast(now);
  }

  private async deal(now: number): Promise<void> {
    const shoe = shuffledShoe(await this.fair.drawsFor(this.commit!), BJ_DECKS);
    this.round = bjlDeal(
      this.bets.map((b) => (b ? { name: b.name, amount: b.amount, training: b.training } : null)),
      shoe,
    );
    this.phase = 'playing';
    if (this.round.phase === 'done') return this.settle(now);
    this.endsAt = now + BJL_TURN_MS;
    this.broadcast(now);
  }

  /** La manche est jouée : toutes les places sont réglées et la graine révélée, en une transaction. */
  private async settle(now: number): Promise<void> {
    const r = this.round!;
    const commit = this.commit!;
    const real = this.bets
      .map((b, i) => ({ b, seat: r.seats[i] }))
      .filter(
        (
          x,
        ): x is {
          b: SeatBet & { roundId: number };
          seat: NonNullable<BjlRound['seats'][number]>;
        } => !!x.b && x.b.roundId !== null && !!x.seat,
      );
    const { seed, balances } = await inTx(this.db, async (tx) => {
      for (const { b, seat } of real) {
        const payout = bjlPayout(seat);
        await this.wallet.rounds.settle(tx, b.roundId, payout, {
          commit: commit.id,
          hands: seat.hands.map((h) => ({ cards: h.cards, bet: h.bet, result: h.result })),
          dealer: r.dealer,
        });
        await recordPlay(tx, b.userId, b.roundId, BLACKJACK_LIVE, bjlStaked(seat), payout);
      }
      return {
        seed: await this.fair.reveal(commit.id, tx),
        balances: await playerBalances(
          tx,
          real.map((x) => x.b.userId),
        ),
      };
    });
    this.phase = 'done';
    this.previous = { round: commit.id, serverSeed: seed };
    this.endsAt = now + BJL_RESULT_MS;
    this.broadcast(now);
    this.bets.forEach((b, i) => {
      if (!b) return;
      this.emit(`user:${b.userId}`, 'blackjack:settled', {
        round: commit.id,
        payout: bjlPayout(r.seats[i]!),
        ...(b.training ? { training: true } : { balance: balances.get(b.userId) }),
      });
    });
  }

  private broadcast(now: number): void {
    this.emit(TABLE, 'blackjack:state', this.view(now));
  }
}
