import type pg from 'pg';
import {
  PK_ACTION_MS,
  PK_BANK_MS,
  PK_BANK_REFILL_MS,
  PK_DISCONNECT_GRACE_MS,
  PK_MAX_SEATS,
  PK_PAUSE_MS,
  PkIllegal,
  newDeck,
  pkAct,
  pkDeal,
  pkHandName,
  pkLegal,
  pkNextButton,
  pkPot,
  pkTimeoutAction,
  pokerActSchema,
  type Card,
  type PkAction,
  type PkHand,
  type PokerMine,
  type PokerView,
} from '@casino/shared';
import type { Db } from '../db/pool';
import type { Commit, FairService } from '../fair/service';
import { AppError } from '../http-error';
import type { Emit } from '../live/roulette';
import { inTx } from '../users/service';

export interface PokerSeat {
  userId: string;
  name: string;
  stack: number;
  /** Manche du grand livre (cave ou inscription). */
  roundId: number;
  sittingOut: boolean;
  /** Décisions manquées d'affilée. */
  timeouts: number;
  /** Partira à la fin de la main. */
  leaving: boolean;
  /** Réserve de temps (ms). */
  bank: number;
  /** Empreinte HMAC de l'adresse IP (anti-collusion), jamais l'adresse elle-même. */
  ipTag: string;
  /** Instant de la déconnexion temps réel (null : connecté). */
  disconnectedAt: number | null;
}

/** Nouvelle place : réserve pleine, connecté. */
export function newSeat(
  s: Pick<PokerSeat, 'userId' | 'name' | 'stack' | 'roundId' | 'ipTag'>,
): PokerSeat {
  return {
    ...s,
    sittingOut: false,
    timeouts: 0,
    leaving: false,
    bank: PK_BANK_MS,
    disconnectedAt: null,
  };
}

/** Comportement propre aux tables d'argent fictif et aux tournois. */
export interface PokerRules {
  game: PokerView['game'];
  blinds(now: number): { small: number; big: number };
  /** Un joueur absent reçoit-il des cartes (tournoi : oui, il est « mis à blinds ») ? */
  dealSittingOut: boolean;
  /** Fin de main, dans la transaction qui révèle la graine : enregistrer les tapis, les départs… */
  handEnded(tx: pg.PoolClient, table: PokerTable): Promise<void>;
  /** Entre deux mains (après la pause) : départs, éliminations, fin de tournoi. */
  betweenHands(table: PokerTable, now: number): Promise<void>;
  /** Décision manquée : absent (tournoi) ou départ après deux absences (table). */
  timedOut(table: PokerTable, seat: number): void;
  extraView(table: PokerTable, now: number): Pick<PokerView, 'buyIn' | 'tournament'>;
}

/**
 * Une table de Texas Hold'em sans limite, 6 places. Toutes ses opérations passent l'une après l'autre dans une file
 * (l'état en mémoire n'est jamais modifié par deux requêtes à la fois).
 *
 * Équité : la graine de la main suivante est engagée (empreinte publiée) avant la donne ; le paquet en découle ; la
 * graine est révélée à la fin de la main. Les cartes des joueurs ne quittent le serveur que vers leur propriétaire,
 * et vers tout le monde à l'abattage.
 */
export class PokerTable {
  emit: Emit = () => {};
  /** Erreur d'une action différée (journalisée par le serveur). */
  onError: (err: unknown) => void = () => {};
  readonly seats: (PokerSeat | null)[] = Array<PokerSeat | null>(PK_MAX_SEATS).fill(null);
  phase: PokerView['phase'] = 'waiting';
  hand: PkHand | null = null;
  button = -1;
  endsAt = 0;
  /** Le joueur à parler puise dans sa réserve depuis `bankFrom`. */
  usingBank = false;
  private bankFrom = 0;
  private turnAt = 0;
  private commit: Commit | null = null;
  private handCommit: Commit | null = null;
  private startStacks: number[] = [];
  private previous: PokerView['previous'] = null;
  private queue: Promise<unknown> = Promise.resolve();
  private ticking = false;

  constructor(
    readonly id: string,
    readonly name: string,
    private readonly db: Db,
    private readonly fair: FairService,
    readonly rules: PokerRules,
    private readonly clock: () => number,
  ) {}

  serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn);
    this.queue = run.catch(() => undefined);
    return run;
  }

  seatOf(userId: string): number {
    return this.seats.findIndex((s) => s?.userId === userId);
  }

  /** Joueurs qui recevront des cartes à la prochaine main. */
  private dealable(): boolean[] {
    return this.seats.map(
      (s) => !!s && s.stack > 0 && (!s.sittingOut || this.rules.dealSittingOut),
    );
  }

  inHand(seat: number): boolean {
    return !!this.hand && this.hand.street !== 'done' && !!this.hand.seats[seat];
  }

  async tick(now = this.clock()): Promise<void> {
    if (this.ticking || this.phase === 'finished') return;
    this.ticking = true;
    try {
      await this.serial(async () => {
        if (this.phase === 'playing' && this.hand && this.hand.toAct !== null) {
          const seat = this.hand.toAct;
          const s = this.seats[seat]!;
          const gone =
            s.disconnectedAt !== null &&
            now >= Math.max(s.disconnectedAt, this.turnAt) + PK_DISCONNECT_GRACE_MS;
          if (!gone && now >= this.endsAt && !this.usingBank && s.bank > 0 && !s.sittingOut) {
            // Temps écoulé : la réserve prend le relais.
            this.usingBank = true;
            this.bankFrom = this.endsAt;
            this.endsAt += s.bank;
            this.broadcast(now);
            return;
          }
          if (gone || now >= this.endsAt) {
            this.spendBank(s, now);
            this.rules.timedOut(this, seat);
            return this.apply(seat, pkTimeoutAction(this.hand), now);
          }
        }
        if (this.phase === 'pause' && now >= this.endsAt) {
          this.phase = 'waiting';
          this.hand = null;
          await this.rules.betweenHands(this, now);
        }
        if (this.phase === 'waiting' && this.dealable().filter(Boolean).length >= 2)
          return this.startHand(now);
      });
    } finally {
      this.ticking = false;
    }
  }

  /** Une décision du joueur (rejouée sans effet si déjà jouée). */
  act(userId: string, raw: unknown): Promise<{ view: PokerView }> {
    const req = pokerActSchema.parse(raw);
    return this.serial(async () => {
      const now = this.clock();
      const seat = this.seatOf(userId);
      const h = this.hand;
      if (seat < 0) throw new AppError(403, 'tu n’es pas assis à cette table', 'not_seated');
      if (!h || this.handCommit?.id !== req.hand)
        throw new AppError(409, 'cette main est terminée', 'stale');
      if (req.step < h.steps) return { view: this.view(now, userId) };
      if (req.step > h.steps || h.toAct !== seat)
        throw new AppError(409, 'ce n’est pas ton tour', 'not_your_turn');
      const s = this.seats[seat]!;
      s.timeouts = 0;
      s.sittingOut = false;
      this.spendBank(s, now);
      await this.apply(seat, req.action, now);
      return { view: this.view(now, userId) };
    });
  }

  private async apply(seat: number, action: PkAction, now: number): Promise<void> {
    const h = this.hand!;
    try {
      pkAct(h, seat, action);
    } catch (err) {
      if (err instanceof PkIllegal) throw new AppError(409, err.message, 'illegal_action');
      throw err;
    }
    if (h.street === 'done') return this.endHand(now);
    this.newTurn(now);
    this.autoAct(now);
    this.broadcast(now);
  }

  private newTurn(now: number): void {
    this.endsAt = now + PK_ACTION_MS;
    this.turnAt = now;
    this.usingBank = false;
  }

  /** Décision prise (ou temps écoulé) : la réserve entamée est décomptée. */
  private spendBank(s: PokerSeat, now: number): void {
    if (this.usingBank) s.bank = Math.max(0, s.bank - Math.max(0, now - this.bankFrom));
    this.usingBank = false;
  }

  /** Connexion temps réel d'un joueur assis (déconnecté : il parle ou se couche d'office à son tour). */
  presence(userId: string, online: boolean, now = this.clock()): void {
    const seat = this.seatOf(userId);
    if (seat < 0) return;
    const s = this.seats[seat]!;
    const was = s.disconnectedAt === null;
    s.disconnectedAt = online ? null : (s.disconnectedAt ?? now);
    if (was !== online) this.broadcast(now);
  }

  /** « Je reviens » : le joueur absent reprend la main (il jouera ses décisions lui-même). */
  back(userId: string): Promise<{ view: PokerView }> {
    return this.serial(() => {
      const seat = this.seatOf(userId);
      if (seat < 0) throw new AppError(403, 'tu n’es pas assis à cette table', 'not_seated');
      const s = this.seats[seat]!;
      s.sittingOut = false;
      s.timeouts = 0;
      this.broadcast();
      return Promise.resolve({ view: this.view(this.clock(), userId) });
    });
  }

  /** Joueur absent ou sur le départ dont c'est le tour : il joue tout de suite (parole ou passe). */
  autoAct(now = this.clock()): void {
    const h = this.hand;
    if (!h || h.toAct === null) return;
    const s = this.seats[h.toAct];
    if (s && (s.sittingOut || s.leaving)) {
      // Différé d'un tour de file : laisse partir l'état courant d'abord.
      this.serial(async () => {
        if (this.hand === h && h.toAct !== null && h.street !== 'done') {
          const seat = h.toAct;
          await this.apply(seat, pkTimeoutAction(h), now);
        }
      }).catch((err: unknown) => this.onError(err));
    }
  }

  private async startHand(now: number): Promise<void> {
    if (!this.commit) this.commit = await this.fair.commit(this.rules.game);
    const commit = this.commit;
    const deck = (await this.fair.drawsFor(commit)).shuffle(newDeck());
    const deal = this.dealable();
    this.button = pkNextButton(deal, this.button);
    this.hand = pkDeal(
      this.seats.map((s, i) =>
        s && deal[i] ? { id: s.userId, name: s.name, stack: s.stack } : null,
      ),
      this.button,
      this.rules.blinds(now),
      deck,
    );
    this.handCommit = commit;
    this.commit = null;
    this.phase = 'playing';
    this.startStacks = this.hand.seats.map((p) => (p ? p.stack + p.total : 0));
    // Chaque main jouée recharge un peu la réserve de temps.
    for (const [i, p] of this.hand.seats.entries())
      if (p) this.seats[i]!.bank = Math.min(PK_BANK_MS, this.seats[i]!.bank + PK_BANK_REFILL_MS);
    for (const [i, p] of this.hand.seats.entries())
      if (p)
        this.emit(`user:${p.id}`, 'poker:hole', {
          table: this.id,
          hand: commit.id,
          seat: i,
          cards: p.hole,
        });
    if (this.hand.street === 'done') return this.endHand(now);
    this.newTurn(now);
    this.autoAct(now);
    this.broadcast(now);
  }

  /** Main finie : tapis mis à jour, graine révélée et tapis enregistrés en une transaction, pause. */
  private async endHand(now: number): Promise<void> {
    const h = this.hand!;
    for (const [i, p] of h.seats.entries()) if (p && this.seats[i]) this.seats[i].stack = p.stack;
    const commit = this.handCommit!;
    const seed = await inTx(this.db, async (tx) => {
      await this.rules.handEnded(tx, this);
      const seed = await this.fair.reveal(commit.id, tx);
      await this.saveHand(tx, commit.id, h);
      return seed;
    });
    this.previous = { hand: commit.id, serverSeed: seed };
    // Graine de la main suivante engagée dès maintenant : publiée pendant la pause, avant la donne.
    this.commit = await this.fair.commit(this.rules.game);
    this.phase = 'pause';
    this.endsAt = now + PK_PAUSE_MS;
    this.broadcast(now);
  }

  /** Historique : la main complète (cartes de tous), filtrée à la lecture selon le lecteur. */
  private async saveHand(tx: pg.PoolClient, id: number, h: PkHand): Promise<void> {
    const players = h.seats.flatMap((p, i) => {
      const s = this.seats[i];
      if (!p || !s) return [];
      const shown = h.showdown && !p.folded;
      return [
        {
          seat: i,
          userId: s.userId,
          ipTag: s.ipTag,
          name: p.name,
          stack: this.startStacks[i] ?? 0,
          cards: [...p.hole],
          shown,
          won: h.won[i] ?? 0,
          net: (h.won[i] ?? 0) - p.total,
          handName: shown ? pkHandName(h, i) : null,
        },
      ];
    });
    await tx.query(
      `INSERT INTO poker_hands (id, game, table_id, table_name, data) VALUES ($1, $2, $3, $4, $5)`,
      [
        id,
        this.rules.game,
        this.id,
        this.name,
        {
          blinds: h.blinds,
          button: h.button,
          board: h.board,
          actions: h.log,
          players: players.map((p) => ({
            seat: p.seat,
            name: p.name,
            stack: p.stack,
            cards: p.cards,
            shown: p.shown,
            won: p.won,
            net: p.net,
            handName: p.handName,
          })),
        },
      ],
    );
    for (const p of players)
      await tx.query(
        `INSERT INTO poker_hand_players (hand_id, user_id, seat, net, ip_tag) VALUES ($1, $2, $3, $4, $5)`,
        [id, p.userId, p.seat, p.net, p.ipTag],
      );
  }

  /** Table fermée (fin de tournoi) : la graine engagée pour une main qui n'aura pas lieu est annulée et révélée. */
  async closeCommit(): Promise<void> {
    const c = this.commit;
    if (!c) return;
    this.commit = null;
    await this.db.query('UPDATE fair_commits SET voided = true WHERE id = $1', [c.id]);
    await this.fair.reveal(c.id);
  }

  broadcast(now = this.clock()): void {
    this.emit(`table:${this.id}`, 'poker:state', this.view(now));
  }

  view(now = this.clock(), _viewer?: string): PokerView {
    const h = this.hand;
    const done = !h || h.street === 'done';
    const legal = h && !done ? pkLegal(h) : null;
    const showCards = !!h && h.street === 'done' && h.showdown;
    return {
      table: this.id,
      game: this.rules.game,
      name: this.name,
      phase: this.phase,
      hand: this.handCommit && h ? this.handCommit.id : (this.commit?.id ?? 0),
      serverHash: (h && !done ? this.handCommit : this.commit)?.serverHash ?? '',
      endsAt: this.endsAt,
      serverNow: now,
      blinds: h?.blinds ?? this.rules.blinds(now),
      button: this.button >= 0 ? this.button : null,
      seats: this.seats.map((s, i) => {
        if (!s) return null;
        const p = h?.seats[i] ?? null;
        const shown = showCards && p && !p.folded;
        return {
          name: s.name,
          stack: p && !done ? p.stack : s.stack,
          bet: p && !done ? p.bet : 0,
          inHand: !!p,
          folded: !!p?.folded,
          allIn: !!p?.allIn,
          sittingOut: s.sittingOut,
          disconnected: s.disconnectedAt !== null,
          bank: s.bank,
          cards: shown ? [...p.hole] : null,
          won: h && done && p ? h.won[i]! : null,
          handName: shown ? pkHandName(h, i) : null,
        };
      }),
      board: h ? [...h.board] : [],
      pot: h && !done ? pkPot(h) : 0,
      toAct: h && !done ? h.toAct : null,
      usingBank: !!h && !done && this.usingBank,
      steps: h?.steps ?? 0,
      legal: legal ? { check: legal.check, call: legal.call, raise: legal.raise } : null,
      previous: this.previous,
      ...this.rules.extraView(this, now),
    };
  }

  mine(userId: string): Promise<PokerMine | null> {
    const seat = this.seatOf(userId);
    if (seat < 0) return Promise.resolve(null);
    const p = this.hand?.seats[seat];
    return Promise.resolve({
      seat,
      hand: this.hand ? (this.handCommit?.id ?? null) : null,
      cards: p ? [...p.hole] : null,
      sittingOut: this.seats[seat]!.sittingOut,
    });
  }

  /** Total des jetons à la table (tapis, ou pots en cours de main). */
  chips(): number {
    if (this.hand && this.hand.street !== 'done')
      return (
        this.hand.seats.reduce((t, p) => t + (p ? p.stack + p.total : 0), 0) +
        this.seats.reduce((t, s, i) => t + (s && !this.hand!.seats[i] ? s.stack : 0), 0)
      );
    return this.seats.reduce((t, s) => t + (s?.stack ?? 0), 0);
  }

  /** Cartes d'une place pendant la main (tests). */
  holeOf(seat: number): Card[] | null {
    return this.hand?.seats[seat]?.hole ?? null;
  }
}
