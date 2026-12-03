import { STARTING_CHIPS, parisMonth } from '@casino/shared';
import type { Db } from '../db/pool';
import { inTx } from '../users/service';
import { post, systemAccount } from '../wallet/ledger';

/** Places gardées au palmarès de chaque saison. */
export const PALMARES_SIZE = 10;

const SEASON_LOCK = 7_220_432;

/**
 * Saisons mensuelles (heure de Paris). Au changement de mois : le classement « Fortune » de la saison close entre au
 * palmarès (10 premiers profils), puis tous les soldes reviennent à 5 000 jetons (écritures avec le compte bonus,
 * tracées au grand livre). Les jetons engagés (manche en cours, place à une table de poker) ne sont pas touchés.
 */
export class SeasonService {
  constructor(private readonly db: Db) {}

  /** Vérifie la saison en cours ; clôt la précédente si le mois a changé. Renvoie le mois clos, s'il y en a un. */
  async check(now = Date.now()): Promise<string | null> {
    const month = parisMonth(now);
    return inTx(this.db, async (tx) => {
      await tx.query('SELECT pg_advisory_xact_lock($1)', [SEASON_LOCK]);
      const { rows } = await tx.query<{ month: string }>(
        'SELECT month FROM seasons WHERE closed_at IS NULL ORDER BY month',
      );
      const open = rows[0]?.month;
      if (open === month) return null;
      if (!open) {
        // Premier démarrage (ou base vide) : la saison commence, sans remise à zéro.
        await tx.query('INSERT INTO seasons (month) VALUES ($1) ON CONFLICT DO NOTHING', [month]);
        return null;
      }
      await tx.query(
        `INSERT INTO season_ranks (month, rank, user_id, name, chips)
         SELECT $1, rank() OVER (ORDER BY chips DESC)::int, id, display_name, chips FROM (
           SELECT u.id, u.display_name, sum(a.balance) AS chips
           FROM users u JOIN ledger_accounts a ON a.user_id = u.id AND a.kind IN ('player', 'escrow')
           WHERE u.kind = 'profile' AND u.adult_at IS NOT NULL
           GROUP BY u.id ORDER BY chips DESC, u.display_name, u.id LIMIT $2) t`,
        [open, PALMARES_SIZE],
      );
      const accounts = await tx.query<{ id: number; balance: number }>(
        `SELECT id, balance FROM ledger_accounts
         WHERE kind = 'player' AND user_id IS NOT NULL AND closed_at IS NULL AND balance <> $1
         ORDER BY id`,
        [STARTING_CHIPS],
      );
      const bonus = await systemAccount(tx, 'bonus', this.db);
      for (const a of accounts.rows) {
        const delta = STARTING_CHIPS - a.balance;
        await post(tx, {
          idemKey: `season:${month}:${a.id}`,
          kind: 'season',
          meta: { closed: open, month },
          legs: [
            { account: bonus, amount: -delta },
            { account: a.id, amount: delta },
          ],
        });
      }
      await tx.query('UPDATE seasons SET closed_at = now() WHERE month = $1', [open]);
      await tx.query('INSERT INTO seasons (month) VALUES ($1) ON CONFLICT DO NOTHING', [month]);
      return open;
    });
  }
}
