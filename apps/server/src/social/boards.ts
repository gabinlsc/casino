import {
  gameById,
  type BoardId,
  type BoardRow,
  type BoardView,
  type HitMetric,
  type SeasonView,
} from '@casino/shared';
import type { Db } from '../db/pool';
import { AppError } from '../http-error';

/** Lignes affichées par classement (mon rang est toujours donné, même au-delà). */
export const BOARD_LIMIT = 50;

const PARIS = `'Europe/Paris'`;
const monthStart = `(date_trunc('month', $1::timestamptz AT TIME ZONE ${PARIS}) AT TIME ZONE ${PARIS})`;
const weekStart = `(date_trunc('week', $1::timestamptz AT TIME ZONE ${PARIS}) AT TIME ZONE ${PARIS})`;

/** Seuls les profils glsc.fr (majeurs déclarés) sont classés ; les invités sont invités à créer un profil. */
const PROFILE = `u.kind = 'profile' AND u.adult_at IS NOT NULL`;

const net = (period: string, gameFilter: string) => `
  SELECT p.user_id, u.display_name AS name, sum(p.payout - p.stake) AS value, 0 AS tb, NULL::text AS detail
  FROM plays p JOIN users u ON u.id = p.user_id
  WHERE ${PROFILE} AND p.created_at >= ${period} ${gameFilter}
  GROUP BY p.user_id, u.display_name`;

/** Requête de chaque onglet : (user_id, name, value, tb, detail), classée par valeur puis départage décroissants. */
function inner(
  board: BoardId,
  game: string | null,
  metric: HitMetric,
): { sql: string; since: string | null } {
  switch (board) {
    case 'fortune':
      // Solde + jetons engagés (manche en cours, place à une table de poker).
      return {
        since: monthStart,
        sql: `SELECT u.id AS user_id, u.display_name AS name, sum(a.balance) AS value, 0 AS tb, NULL::text AS detail
              FROM users u JOIN ledger_accounts a ON a.user_id = u.id AND a.kind IN ('player', 'escrow')
              WHERE ${PROFILE} GROUP BY u.id`,
      };
    case 'semaine':
      return { since: weekStart, sql: net(weekStart, '') };
    case 'jeu':
      return { since: monthStart, sql: net(monthStart, 'AND p.game = $4') };
    case 'poker-cash':
      return { since: monthStart, sql: net(monthStart, `AND p.game = 'poker-cash'`) };
    case 'poker-sng':
      return {
        since: monthStart,
        sql: `SELECT p.user_id, u.display_name AS name, count(*) FILTER (WHERE p.place = 1) AS value,
                count(*) FILTER (WHERE p.place = 2) AS tb, count(*)::text AS detail
              FROM plays p JOIN users u ON u.id = p.user_id
              WHERE ${PROFILE} AND p.game = 'poker-sng' AND p.created_at >= ${monthStart}
              GROUP BY p.user_id, u.display_name`,
      };
    case 'coup': {
      // Plus gros coup de toujours (hors poker) : multiplicateur (gain / mise) ou jetons gagnés (gain − mise).
      const expr =
        metric === 'mult' ? 'round(p.payout::numeric / p.stake, 2)' : '(p.payout - p.stake)';
      return {
        since: null,
        sql: `SELECT DISTINCT ON (p.user_id) p.user_id, u.display_name AS name, ${expr} AS value, 0 AS tb,
                p.game AS detail
              FROM plays p JOIN users u ON u.id = p.user_id
              WHERE ${PROFILE} AND p.payout > p.stake AND p.game NOT LIKE 'poker%'
                AND $1::timestamptz IS NOT NULL ${game ? 'AND p.game = $4' : ''}
              ORDER BY p.user_id, ${expr} DESC, p.id`,
      };
    }
  }
}

function detailOf(board: BoardId, raw: string | null, tb: number): string | undefined {
  if (raw === null) return undefined;
  if (board === 'coup') return gameById(raw)?.name ?? raw;
  if (board === 'poker-sng') {
    const n = Number(raw);
    return `${tb} deuxième${tb > 1 ? 's' : ''} place${tb > 1 ? 's' : ''} · ${n} tournoi${n > 1 ? 's' : ''}`;
  }
  return undefined;
}

export class BoardService {
  constructor(private readonly db: Db) {}

  async board(
    me: string | null,
    board: BoardId,
    opts: { game?: string | null; metric?: HitMetric } = {},
    now = Date.now(),
  ): Promise<BoardView> {
    const game = board === 'jeu' || board === 'coup' ? (opts.game ?? null) : null;
    if (board === 'jeu' && !game) throw new AppError(400, 'jeu manquant', 'bad_game');
    if (game && !gameById(game)?.ready) throw new AppError(400, 'jeu inconnu', 'bad_game');
    if (board === 'coup' && game?.startsWith('poker'))
      throw new AppError(400, 'pas de « plus gros coup » au poker', 'bad_game');
    const metric: HitMetric = opts.metric ?? 'mult';
    const q = inner(board, game, metric);
    const params: unknown[] = [new Date(now), me, BOARD_LIMIT];
    if (game) params.push(game);
    const { rows } = await this.db.query<{
      user_id: string;
      name: string;
      value: string;
      tb: string;
      detail: string | null;
      rank: number;
      rn: string;
      total: number;
      since: Date | null;
    }>(
      `WITH v AS (${q.sql}),
       r AS (SELECT v.*, rank() OVER (ORDER BY value DESC, tb DESC)::int AS rank,
                    row_number() OVER (ORDER BY value DESC, tb DESC, name, user_id) AS rn,
                    count(*) OVER ()::int AS total FROM v)
       SELECT r.*, ${q.since ?? 'NULL::timestamptz'} AS since FROM r
       WHERE rn <= $3 OR user_id = $2::uuid ORDER BY rn`,
      params,
    );
    const toRow = (r: (typeof rows)[number]): BoardRow => {
      const detail = detailOf(board, r.detail, Number(r.tb));
      return { rank: r.rank, name: r.name, value: Number(r.value), ...(detail ? { detail } : {}) };
    };
    const mine = me ? rows.find((r) => r.user_id === me) : undefined;
    let since: string | null = null;
    if (q.since) {
      const s = await this.db.query<{ since: Date }>(`SELECT ${q.since} AS since`, [new Date(now)]);
      since = s.rows[0]!.since.toISOString();
    }
    return {
      board,
      game,
      metric: board === 'coup' ? metric : null,
      since,
      rows: rows.filter((r) => Number(r.rn) <= BOARD_LIMIT).map(toRow),
      me: mine ? toRow(mine) : null,
      total: rows[0]?.total ?? 0,
    };
  }

  /** Palmarès des saisons passées (les 12 dernières). */
  async seasons(): Promise<SeasonView[]> {
    const { rows } = await this.db.query<{
      month: string;
      rank: number;
      name: string;
      chips: string;
    }>(
      `SELECT r.month, r.rank, r.name, r.chips FROM season_ranks r
       WHERE r.month IN (SELECT month FROM seasons WHERE closed_at IS NOT NULL ORDER BY month DESC LIMIT 12)
       ORDER BY r.month DESC, r.rank`,
    );
    const out: SeasonView[] = [];
    for (const r of rows) {
      let s = out.at(-1);
      if (s?.month !== r.month) out.push((s = { month: r.month, rows: [] }));
      s.rows.push({ rank: r.rank, name: r.name, value: Number(r.chips) });
    }
    return out;
  }
}
