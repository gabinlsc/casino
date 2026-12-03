import type { Card, PokerHandRecord } from '@casino/shared';
import type { Db } from '../db/pool';

interface StoredHand {
  blinds: { small: number; big: number };
  button: number;
  board: Card[];
  actions: PokerHandRecord['actions'];
  players: {
    seat: number;
    name: string;
    stack: number;
    cards: Card[];
    shown: boolean;
    won: number;
    net: number;
    handName: string | null;
  }[];
}

/** Conservation de l'historique des mains et des empreintes d'IP (anti-collusion). */
export const POKER_HISTORY_DAYS = 90;

/** Historique des mains de poker d'un joueur. */
export class PokerHistory {
  constructor(private readonly db: Db) {}

  /** Mes dernières mains : les cartes des autres n'y figurent que si elles ont été montrées à l'abattage. */
  async list(userId: string, limit = 20): Promise<PokerHandRecord[]> {
    const { rows } = await this.db.query<{
      id: string;
      game: PokerHandRecord['game'];
      table_id: string;
      table_name: string;
      data: StoredHand;
      created_at: Date;
      server_seed: string;
      seat: number;
    }>(
      `SELECT h.id, h.game, h.table_id, h.table_name, h.data, h.created_at, c.server_seed, p.seat
       FROM poker_hand_players p
       JOIN poker_hands h ON h.id = p.hand_id
       JOIN fair_commits c ON c.id = h.id
       WHERE p.user_id = $1
       ORDER BY h.id DESC LIMIT $2`,
      [userId, limit],
    );
    return rows.map((r) => ({
      hand: Number(r.id),
      game: r.game,
      table: r.table_id,
      tableName: r.table_name,
      at: r.created_at.toISOString(),
      blinds: r.data.blinds,
      button: r.data.button,
      board: r.data.board,
      actions: r.data.actions,
      serverSeed: r.server_seed,
      players: r.data.players.map((p) => {
        const me = p.seat === r.seat;
        return {
          seat: p.seat,
          name: p.name,
          stack: p.stack,
          cards: me || p.shown ? p.cards : null,
          won: p.won,
          net: p.net,
          handName: p.handName,
          me,
        };
      }),
    }));
  }

  async exportFor(userId: string): Promise<Record<string, unknown>> {
    return { pokerHands: await this.list(userId, 10_000) };
  }

  /** Purge : mains (et empreintes d'IP) de plus de 90 jours, signalements compris. */
  async purge(): Promise<number> {
    const hands = await this.db.query(
      `DELETE FROM poker_hands WHERE created_at < now() - make_interval(days => $1)`,
      [POKER_HISTORY_DAYS],
    );
    const flags = await this.db.query(
      `DELETE FROM poker_flags WHERE created_at < now() - make_interval(days => $1)`,
      [POKER_HISTORY_DAYS],
    );
    return (hands.rowCount ?? 0) + (flags.rowCount ?? 0);
  }
}
