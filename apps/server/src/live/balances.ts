import type pg from 'pg';
import type { Db } from '../db/pool';

/** Soldes des joueurs, lus dans la transaction de règlement (envoyés à chacun avec son gain). */
export async function playerBalances(
  tx: pg.PoolClient,
  ids: string[],
): Promise<Map<string, number>> {
  const m = new Map<string, number>();
  if (!ids.length) return m;
  const { rows } = await tx.query<{ user_id: string; balance: string }>(
    `SELECT user_id, balance FROM ledger_accounts WHERE kind = 'player' AND user_id = ANY($1::uuid[])`,
    [ids],
  );
  for (const r of rows) m.set(r.user_id, Number(r.balance));
  return m;
}

/** Manches de table partagée interrompues (arrêt avant le tirage) : marquées annulées, graine publiée. */
export async function voidPending(
  db: Db,
  reveal: (id: number) => Promise<unknown>,
  game: string,
): Promise<void> {
  const { rows } = await db.query<{ id: number }>(
    `SELECT id FROM fair_commits WHERE game = $1 AND server_seed IS NULL`,
    [game],
  );
  for (const { id } of rows) {
    await db.query('UPDATE fair_commits SET voided = true WHERE id = $1', [id]);
    await reveal(id);
  }
}
