import {
  POKER_SNG,
  SNG_BUY_IN,
  SNG_LEVEL_MS,
  SNG_SEATS,
  SNG_STACK,
  sngBlinds,
  sngPrizes,
  sngRegisterSchema,
  type PokerView,
  type SngLobby,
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

interface Entry {
  userId: string;
  name: string;
  roundId: number;
  ipTag: string;
}

interface Tournament {
  id: string;
  entries: Entry[];
  startedAt: number;
  table: PokerTable;
  /** Éliminés, du dernier sorti au premier. */
  results: { userId: string; name: string; place: number; prize: number }[];
  finishedAt: number | null;
}

/** Un tournoi terminé reste visible (classement) ce temps-là. */
export const SNG_LINGER_MS = 2 * 60_000;

/**
 * Sit & Go : inscription (500 jetons placés sous séquestre), départ à 6 inscrits ou 3 minutes après la première
 * inscription s'il y en a au moins 2, puis un tournoi à une table jusqu'à ce qu'il ne reste qu'un joueur.
 * Les jetons de tournoi n'existent qu'en mémoire : seules les inscriptions et les prix passent par le grand livre,
 * en une transaction à la dernière main. Après un arrêt du serveur, un tournoi interrompu est annulé et les
 * inscriptions rendues.
 */
export class PokerSng {
  private forming: { id: string; entries: Entry[] } | null = null;
  private readonly running = new Map<string, Tournament>();
  private seq = 0;
  private queue: Promise<unknown> = Promise.resolve();
  private emitFn: Emit = () => {};

  constructor(
    private readonly db: Db,
    private readonly users: UserService,
    private readonly wallet: WalletService,
    private readonly fair: FairService,
    public clock: () => number = Date.now,
  ) {
    wallet.registerRecovery(POKER_SNG, (r) => (this.knows(r.id) ? 'keep' : 'refund'));
  }

  set emit(fn: Emit) {
    this.emitFn = fn;
    for (const t of this.running.values()) t.table.emit = fn;
  }
  get emit(): Emit {
    return this.emitFn;
  }

  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn);
    this.queue = run.catch(() => undefined);
    return run;
  }

  /** Tournoi terminé, dans la transaction des prix (résultats pour games.glsc.fr). */
  onFinished?: (tx: pg.PoolClient, roundIds: number[]) => Promise<void>;

  private knows(roundId: number): boolean {
    if (this.forming?.entries.some((e) => e.roundId === roundId)) return true;
    for (const t of this.running.values())
      if (!t.finishedAt && t.entries.some((e) => e.roundId === roundId)) return true;
    return false;
  }

  /** Tournoi (en cours ou récent) par identifiant de table. */
  table(id: string): PokerTable | undefined {
    return this.running.get(id)?.table;
  }

  private tournamentOf(userId: string): Tournament | undefined {
    for (const t of this.running.values())
      if (
        !t.finishedAt &&
        t.entries.some((e) => e.userId === userId) &&
        !t.results.some((r) => r.userId === userId)
      )
        return t;
    return undefined;
  }

  lobby(userId?: string): SngLobby {
    const f = this.forming;
    const playing = userId ? this.tournamentOf(userId) : undefined;
    const now = this.clock();
    return {
      forming: f ? { id: f.id, players: f.entries.map((e) => e.name) } : null,
      running: [...this.running.values()].map((t) => ({
        id: t.id,
        players: t.table.seats.filter(Boolean).length,
        level: sngBlinds(now - t.startedAt).level,
      })),
      mine: playing
        ? { id: playing.id, status: 'playing' }
        : f && userId && f.entries.some((e) => e.userId === userId)
          ? { id: f.id, status: 'registered' }
          : null,
    };
  }

  private broadcastLobby(): void {
    this.emitFn('table:poker-sng', 'sng:lobby', this.lobby());
  }

  register(
    userId: string,
    raw: unknown,
    ipTag: string,
  ): Promise<{ lobby: SngLobby; balance: number }> {
    const req = sngRegisterSchema.parse(raw);
    return this.serial(async () => {
      const user = await this.users.get(userId);
      if (!user) throw new AppError(401, 'connexion requise', 'unauthorized');
      if (user.kind !== 'profile')
        throw new AppError(403, 'le poker est réservé aux profils glsc.fr', 'profile_only');
      const idemKey = `${userId}:${POKER_SNG}:${req.requestId}`;
      const f = (this.forming ??= {
        id: `sng-${Date.now().toString(36)}-${++this.seq}`,
        entries: [],
      });
      const { roundId, replayed, balance } = await inTx(this.db, async (tx) => {
        await this.users.assertCanPlay(userId, tx);
        const prev = await this.wallet.rounds.get(tx, { idemKey });
        if (!prev) {
          if (this.tournamentOf(userId) || f.entries.some((e) => e.userId === userId))
            throw new AppError(409, 'tu es déjà inscrit à un tournoi', 'already_registered');
          if (f.entries.some((e) => e.ipTag === ipTag))
            throw new AppError(
              409,
              'un autre compte de ta connexion est déjà inscrit à ce tournoi',
              'same_network',
            );
        }
        const opened = await this.wallet.rounds.open(tx, {
          userId,
          game: POKER_SNG,
          stake: SNG_BUY_IN,
          idemKey,
          state: { sng: f.id },
        });
        if (!opened.replayed) await this.users.touchPlay(userId, tx);
        return {
          roundId: opened.round.id,
          replayed: opened.replayed,
          balance: await this.wallet.balance(userId, tx),
        };
      });
      if (!replayed) {
        f.entries.push({ userId, name: user.display_name, roundId, ipTag });
        if (f.entries.length >= SNG_SEATS) this.launch();
        this.broadcastLobby();
      }
      return { lobby: this.lobby(userId), balance };
    });
  }

  /** Se désinscrire avant le départ : inscription rendue. */
  unregister(userId: string): Promise<{ lobby: SngLobby; balance: number }> {
    return this.serial(async () => {
      const f = this.forming;
      const i = f ? f.entries.findIndex((e) => e.userId === userId) : -1;
      if (!f || i < 0)
        throw new AppError(409, 'tu n’es inscrit à aucun tournoi en formation', 'not_registered');
      const [e] = f.entries.splice(i, 1);
      await inTx(this.db, (tx) => this.wallet.rounds.refund(tx, e!.roundId, 'désinscription'));
      if (!f.entries.length) this.forming = null;
      this.broadcastLobby();
      return { lobby: this.lobby(userId), balance: await this.wallet.balance(userId) };
    });
  }

  async start(): Promise<void> {
    await voidPending(this.db, (id) => this.fair.reveal(id), POKER_SNG);
  }

  presence(userId: string, online: boolean): void {
    for (const t of this.running.values()) t.table.presence(userId, online, this.clock());
  }

  /** Inscrit ou en jeu dans un tournoi. */
  seated(userId: string): boolean {
    return !!this.tournamentOf(userId) || !!this.forming?.entries.some((e) => e.userId === userId);
  }

  async tick(now = this.clock()): Promise<void> {
    await this.serial(() => {
      for (const t of this.running.values())
        if (t.finishedAt && now >= t.finishedAt + SNG_LINGER_MS) {
          this.running.delete(t.id);
          this.broadcastLobby();
        }
      return Promise.resolve();
    });
    await Promise.all([...this.running.values()].map((t) => t.table.tick(now)));
  }

  private launch(now = this.clock()): void {
    const f = this.forming!;
    this.forming = null;
    const t: Tournament = {
      id: f.id,
      entries: f.entries,
      startedAt: now,
      results: [],
      finishedAt: null,
      table: null as unknown as PokerTable,
    };
    const rules: PokerRules = {
      game: POKER_SNG,
      blinds: (at) => {
        const { small, big } = sngBlinds(at - t.startedAt);
        return { small, big };
      },
      dealSittingOut: true,
      handEnded: (tx, table) => this.handEnded(tx, t, table),
      betweenHands: async (table) => {
        // Les éliminés quittent la table une fois le résultat de la main affiché.
        for (const [i, s] of table.seats.entries()) if (s && s.stack === 0) table.seats[i] = null;
        if (t.finishedAt) table.phase = 'finished';
        table.broadcast();
        if (t.finishedAt) await table.closeCommit();
      },
      timedOut: (table, seat) => {
        table.seats[seat]!.sittingOut = true;
      },
      extraView: (table, at) => {
        const b = sngBlinds(at - t.startedAt);
        return {
          buyIn: null,
          tournament: {
            level: b.level,
            nextLevelAt: t.startedAt + b.level * SNG_LEVEL_MS,
            prizes: sngPrizes(),
            players: t.entries.length,
            results: t.results.map(({ name, place, prize }) => ({ name, place, prize })),
          },
        };
      },
    };
    t.table = new PokerTable(t.id, `Sit & Go ${t.id.slice(-4)}`, this.db, this.fair, rules, () =>
      this.clock(),
    );
    t.table.emit = this.emitFn;
    for (const [i, e] of t.entries.entries())
      t.table.seats[i] = newSeat({
        userId: e.userId,
        name: e.name,
        stack: SNG_STACK,
        roundId: e.roundId,
        ipTag: e.ipTag,
      });
    this.running.set(t.id, t);
    for (const e of t.entries) this.emitFn(`user:${e.userId}`, 'sng:started', { id: t.id });
  }

  /**
   * Fin d'une main : éliminations (à égalité de sortie, la meilleure place va à qui avait le plus gros tapis au début
   * de la main), et, s'il ne reste qu'un joueur, prix versés et inscriptions closes.
   */
  private async handEnded(tx: pg.PoolClient, t: Tournament, table: PokerTable): Promise<void> {
    const h = table.hand!;
    const alive = table.seats.filter((s) => s && s.stack > 0).length;
    const busted = table.seats
      .flatMap((s, i) => {
        const p = h.seats[i];
        if (!s || s.stack > 0 || !p) return [];
        return [{ s, startStack: p.stack - h.won[i]! + p.total }];
      })
      .sort((a, b) => b.startStack - a.startStack);
    const prizes = sngPrizes();
    busted.forEach(({ s }, k) => {
      const place = alive + 1 + k;
      t.results.unshift({ userId: s.userId, name: s.name, place, prize: prizes[place - 1] ?? 0 });
    });
    t.results.sort((a, b) => a.place - b.place);
    if (alive > 1) return;
    const winner = table.seats.find((s) => s && s.stack > 0)!;
    t.results.unshift({ userId: winner.userId, name: winner.name, place: 1, prize: prizes[0]! });
    t.finishedAt = this.clock();
    for (const r of t.results) {
      const e = t.entries.find((x) => x.userId === r.userId)!;
      await this.wallet.rounds.settle(tx, e.roundId, r.prize, { sng: t.id, place: r.place });
      await recordPlay(tx, e.userId, e.roundId, POKER_SNG, SNG_BUY_IN, r.prize, r.place);
    }
    await this.onFinished?.(
      tx,
      t.entries.map((e) => e.roundId),
    );
    for (const r of t.results)
      this.emitFn(`user:${r.userId}`, 'sng:finished', { id: t.id, place: r.place, prize: r.prize });
  }

  views(): PokerView[] {
    return [...this.running.values()].map((t) => t.table.view());
  }
}
