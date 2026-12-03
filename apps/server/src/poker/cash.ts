import {
  CASH_TABLES,
  POKER_CASH,
  pokerSitOutSchema,
  pokerSitSchema,
  pokerTopUpSchema,
  type PokerMine,
  type PokerView,
} from '@casino/shared';
import type pg from 'pg';
import type { Db } from '../db/pool';
import type { FairService } from '../fair/service';
import { recordPlay } from '../games/engine';
import { AppError } from '../http-error';
import type { Emit } from '../live/roulette';
import { voidPending } from '../live/balances';
import { inTx, type UserService } from '../users/service';
import type { WalletService } from '../wallet/service';
import { PokerTable, newSeat, type PokerRules } from './table';

interface CashState {
  table: string;
  seat: number;
  /** Tapis à la fin de la dernière main jouée (rendu au départ, ou à la reprise après un arrêt). */
  stack: number;
}

/**
 * Tables de poker d'argent fictif : on s'assoit avec une cave (jetons du casino, placés sous séquestre), on joue, on
 * se lève avec son tapis. Aucune commission : les jetons ne font que changer de mains entre joueurs.
 *
 * Grand livre : la cave ouvre une manche (mise = cave, augmentée à chaque recave) ; le départ la règle avec le tapis.
 * Après chaque main, le tapis de chaque joueur est enregistré dans sa manche : après un arrêt du serveur, chacun
 * récupère son tapis du début de la main interrompue (la main est annulée, la somme des tapis est intacte).
 */
export class PokerCash {
  readonly tables = new Map<string, PokerTable>();
  private emitFn: Emit = () => {};

  constructor(
    private readonly db: Db,
    private readonly users: UserService,
    private readonly wallet: WalletService,
    private readonly fair: FairService,
    public clock: () => number = Date.now,
  ) {
    for (const t of CASH_TABLES) {
      const rules: PokerRules = {
        game: POKER_CASH,
        blinds: () => ({ small: t.small, big: t.big }),
        dealSittingOut: false,
        handEnded: (tx, table) => this.saveStacks(tx, table),
        betweenHands: (table) => this.cleanup(table),
        timedOut: (table, seat) => {
          const s = table.seats[seat]!;
          // Deux décisions manquées d'affilée : le joueur se lève à la fin de la main.
          if (++s.timeouts >= 2) s.leaving = true;
        },
        extraView: () => ({ buyIn: { min: t.minBuyIn, max: t.maxBuyIn }, tournament: null }),
      };
      this.tables.set(t.id, new PokerTable(t.id, t.name, db, fair, rules, () => this.clock()));
    }
    // Reprise : une cave dont la table ne connaît pas le joueur (serveur redémarré) est rendue avec son tapis.
    wallet.registerRecovery(POKER_CASH, (r) => {
      const st = r.state as CashState;
      const table = this.tables.get(st.table);
      if (table?.seats.some((s) => s?.roundId === r.id)) return 'keep';
      return { payout: st.stack, state: st };
    });
  }

  set emit(fn: Emit) {
    this.emitFn = fn;
    for (const t of this.tables.values()) t.emit = fn;
  }
  get emit(): Emit {
    return this.emitFn;
  }

  table(id: string): PokerTable {
    const t = this.tables.get(id);
    if (!t) throw new AppError(404, 'table inconnue', 'no_table');
    return t;
  }

  /** Démarrage : les graines engagées pour des mains interrompues par un arrêt sont annulées et révélées. */
  async start(): Promise<void> {
    await voidPending(this.db, (id) => this.fair.reveal(id), POKER_CASH);
  }

  /** Une place à une table de poker (refus de supprimer son compte tant qu'on est assis). */
  seated(userId: string): boolean {
    return [...this.tables.values()].some((t) => t.seatOf(userId) >= 0);
  }

  async tick(now = this.clock()): Promise<void> {
    await Promise.all([...this.tables.values()].map((t) => t.tick(now)));
  }

  private config(id: string) {
    return CASH_TABLES.find((t) => t.id === id)!;
  }

  /** S'asseoir avec une cave. */
  sit(
    userId: string,
    tableId: string,
    raw: unknown,
    ipTag: string,
  ): Promise<{ mine: PokerMine; balance: number }> {
    const req = pokerSitSchema.parse(raw);
    const table = this.table(tableId);
    const cfg = this.config(tableId);
    return table.serial(async () => {
      const user = await this.users.get(userId);
      if (!user) throw new AppError(401, 'connexion requise', 'unauthorized');
      if (user.kind !== 'profile')
        throw new AppError(403, 'le poker est réservé aux profils glsc.fr', 'profile_only');
      if (req.buyIn < cfg.minBuyIn || req.buyIn > cfg.maxBuyIn)
        throw new AppError(
          400,
          `cave entre ${cfg.minBuyIn.toLocaleString('fr-FR')} et ${cfg.maxBuyIn.toLocaleString('fr-FR')} jetons`,
          'bad_buy_in',
        );
      const idemKey = `${userId}:${POKER_CASH}:${req.requestId}`;
      const already = table.seatOf(userId);
      const { roundId, replayed, balance } = await inTx(this.db, async (tx) => {
        await this.users.assertCanPlay(userId, tx);
        const prev = await this.wallet.rounds.get(tx, { idemKey });
        if (!prev) {
          if (already >= 0)
            throw new AppError(409, 'tu es déjà assis à cette table', 'already_seated');
          if (table.seats[req.seat]) throw new AppError(409, 'place déjà prise', 'seat_taken');
          // Anti-collusion : deux comptes de la même connexion ne s'assoient pas à la même table.
          if (table.seats.some((s) => s?.ipTag === ipTag))
            throw new AppError(
              409,
              'un autre compte de ta connexion est déjà assis à cette table',
              'same_network',
            );
        }
        const opened = await this.wallet.rounds.open<CashState>(tx, {
          userId,
          game: POKER_CASH,
          stake: req.buyIn,
          idemKey,
          state: { table: tableId, seat: req.seat, stack: req.buyIn },
        });
        if (!opened.replayed) await this.users.touchPlay(userId, tx);
        return {
          roundId: opened.round.id,
          replayed: opened.replayed,
          balance: await this.wallet.balance(userId, tx),
        };
      });
      if (replayed) {
        if (already < 0) throw new AppError(409, 'cette cave est déjà close', 'stale');
      } else {
        table.seats[req.seat] = newSeat({
          userId,
          name: user.display_name,
          stack: req.buyIn,
          roundId,
          ipTag,
        });
        table.broadcast();
      }
      return { mine: (await table.mine(userId))!, balance };
    });
  }

  /** Recave entre deux mains, jusqu'à la cave maximale. */
  topUp(
    userId: string,
    tableId: string,
    raw: unknown,
  ): Promise<{ mine: PokerMine; balance: number }> {
    const req = pokerTopUpSchema.parse(raw);
    const table = this.table(tableId);
    const cfg = this.config(tableId);
    return table.serial(async () => {
      const seat = table.seatOf(userId);
      if (seat < 0) throw new AppError(403, 'tu n’es pas assis à cette table', 'not_seated');
      if (table.inHand(seat))
        throw new AppError(409, 'recave possible entre deux mains', 'in_hand');
      const s = table.seats[seat]!;
      if (s.stack + req.amount > cfg.maxBuyIn)
        throw new AppError(
          400,
          `tapis maximal : ${cfg.maxBuyIn.toLocaleString('fr-FR')} jetons`,
          'bad_buy_in',
        );
      const balance = await inTx(this.db, async (tx) => {
        const round = await this.wallet.rounds.get(tx, { id: s.roundId }, true);
        if (!round || round.status !== 'open') throw new AppError(409, 'cave close', 'stale');
        await this.wallet.rounds.addStake(
          tx,
          round,
          req.amount,
          `${s.roundId}:topup:${req.requestId}`,
        );
        await tx.query(
          `UPDATE rounds SET state = jsonb_set(state, '{stack}', to_jsonb($2::int)), updated_at = now()
           WHERE id = $1`,
          [s.roundId, s.stack + req.amount],
        );
        return this.wallet.balance(userId, tx);
      });
      s.stack += req.amount;
      table.broadcast();
      return { mine: (await table.mine(userId))!, balance };
    });
  }

  /** Se lever : tout de suite hors d'une main, sinon à la fin de la main (en passant quand c'est son tour). */
  leave(userId: string, tableId: string): Promise<{ left: boolean; balance: number }> {
    const table = this.table(tableId);
    return table.serial(async () => {
      const seat = table.seatOf(userId);
      if (seat < 0) throw new AppError(403, 'tu n’es pas assis à cette table', 'not_seated');
      if (table.inHand(seat)) {
        table.seats[seat]!.leaving = true;
        table.autoAct();
        table.broadcast();
        return { left: false, balance: await this.wallet.balance(userId) };
      }
      await inTx(this.db, (tx) => this.cashOut(tx, table, seat));
      table.broadcast();
      return { left: true, balance: await this.wallet.balance(userId) };
    });
  }

  /** Pause (« sit out ») : plus de cartes jusqu'au retour ; la place et le tapis restent. */
  sitOut(userId: string, tableId: string, raw: unknown): Promise<{ view: PokerView }> {
    const { sitOut } = pokerSitOutSchema.parse(raw);
    const table = this.table(tableId);
    if (!sitOut) return table.back(userId);
    return table.serial(() => {
      const seat = table.seatOf(userId);
      if (seat < 0) throw new AppError(403, 'tu n’es pas assis à cette table', 'not_seated');
      table.seats[seat]!.sittingOut = true;
      table.autoAct();
      table.broadcast();
      return Promise.resolve({ view: table.view(this.clock(), userId) });
    });
  }

  /** Connexion temps réel perdue ou retrouvée. */
  presence(userId: string, online: boolean): void {
    for (const t of this.tables.values()) t.presence(userId, online, this.clock());
  }

  /** Rend le tapis au joueur et libère sa place. */
  private async cashOut(tx: pg.PoolClient, table: PokerTable, seat: number): Promise<void> {
    const s = table.seats[seat]!;
    const round = await this.wallet.rounds.settle<CashState>(tx, s.roundId, s.stack, {
      table: table.id,
      seat,
      stack: s.stack,
    });
    await recordPlay(tx, s.userId, s.roundId, POKER_CASH, Number(round.stake), s.stack);
    table.seats[seat] = null;
    this.emitFn(`user:${s.userId}`, 'poker:left', { table: table.id, stack: s.stack });
  }

  private async saveStacks(tx: pg.PoolClient, table: PokerTable): Promise<void> {
    for (const s of table.seats)
      if (s)
        await tx.query(
          `UPDATE rounds SET state = jsonb_set(state, '{stack}', to_jsonb($2::int)), updated_at = now()
           WHERE id = $1`,
          [s.roundId, s.stack],
        );
  }

  /** Entre deux mains : départs demandés, joueurs sans jetons. */
  private async cleanup(table: PokerTable): Promise<void> {
    const out = table.seats.flatMap((s, i) => (s && (s.leaving || s.stack === 0) ? [i] : []));
    if (!out.length) return;
    await inTx(this.db, async (tx) => {
      for (const i of out) await this.cashOut(tx, table, i);
    });
    table.broadcast();
  }

  views(now = this.clock()): PokerView[] {
    return [...this.tables.values()].map((t) => t.view(now));
  }
}
