import type { Db } from '../db/pool';

/**
 * Audit complet du grand livre (tests, commande `deploy.sh audit`, tâche périodique). Tout résultat non vide est
 * une anomalie grave : un jeton créé ou perdu hors barème.
 */
export interface LedgerAudit {
  ok: boolean;
  /** Somme de tous les comptes : toujours 0 (le compte bonus porte, en négatif, tous les jetons créés). */
  total: number;
  /** Jetons en circulation (= −solde du compte bonus). */
  issued: number;
  /** Comptes dont le solde diffère de la somme de leurs écritures. */
  accountMismatches: number[];
  /** Transactions dont les écritures ne s'équilibrent pas. */
  unbalancedTx: number[];
  /** Comptes de joueur, de séquestre ou de table négatifs. */
  negative: number[];
  /** Séquestres dont le solde diffère de la somme des mises des manches ouvertes du joueur. */
  escrowMismatches: number[];
}

export async function auditLedger(db: Db): Promise<LedgerAudit> {
  const ids = async (sql: string) => (await db.query<{ id: number }>(sql)).rows.map((r) => r.id);
  const { rows } = await db.query<{ total: string; issued: string }>(
    `SELECT COALESCE(sum(balance), 0)::text AS total,
            COALESCE(-sum(balance) FILTER (WHERE kind = 'bonus'), 0)::text AS issued
     FROM ledger_accounts`,
  );
  const total = Number(rows[0]!.total);
  const out: LedgerAudit = {
    ok: false,
    total,
    issued: Number(rows[0]!.issued),
    accountMismatches: await ids(
      `SELECT a.id FROM ledger_accounts a
       LEFT JOIN (SELECT account_id, sum(amount) AS s FROM ledger_entries GROUP BY account_id) e ON e.account_id = a.id
       WHERE a.balance <> COALESCE(e.s, 0) ORDER BY a.id`,
    ),
    unbalancedTx: await ids(
      `SELECT tx_id AS id FROM ledger_entries GROUP BY tx_id HAVING sum(amount) <> 0 ORDER BY tx_id`,
    ),
    negative: await ids(
      `SELECT id FROM ledger_accounts WHERE kind NOT IN ('house', 'bonus') AND balance < 0 ORDER BY id`,
    ),
    escrowMismatches: await ids(
      `SELECT a.id FROM ledger_accounts a
       LEFT JOIN (SELECT user_id, sum(stake) AS s FROM rounds WHERE status = 'open' GROUP BY user_id) r
         ON r.user_id = a.user_id
       WHERE a.kind = 'escrow' AND a.balance <> COALESCE(r.s, 0) ORDER BY a.id`,
    ),
  };
  out.ok =
    total === 0 &&
    out.accountMismatches.length === 0 &&
    out.unbalancedTx.length === 0 &&
    out.negative.length === 0 &&
    out.escrowMismatches.length === 0;
  return out;
}
