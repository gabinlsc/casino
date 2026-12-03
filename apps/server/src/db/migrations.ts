import type { Db } from './pool';

export interface Migration {
  id: string;
  sql: string;
}

/**
 * Migrations embarquées dans le bundle (aucun fichier à copier dans l'image Docker).
 * Règle : on n'édite JAMAIS une migration publiée, on en ajoute une nouvelle à la fin.
 */
export const MIGRATIONS: Migration[] = [
  {
    id: '001_base',
    sql: `
      -- Socle : rien de métier ici, chaque fonctionnalité ajoute ses propres tables.
      CREATE EXTENSION IF NOT EXISTS pgcrypto;
    `,
  },
];

/** Verrou consultatif : deux processus qui démarrent en même temps n'appliquent pas deux fois une migration. */
const LOCK_KEY = 7_220_431;

export async function migrate(
  db: Db,
  log: (msg: string) => void = () => {},
  migrations: readonly Migration[] = MIGRATIONS,
): Promise<string[]> {
  const client = await db.connect();
  const applied: string[] = [];
  try {
    await client.query('SELECT pg_advisory_lock($1)', [LOCK_KEY]);
    await client.query(
      `CREATE TABLE IF NOT EXISTS schema_migrations (
         id text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`,
    );
    const done = new Set(
      (await client.query<{ id: string }>('SELECT id FROM schema_migrations')).rows.map(
        (r) => r.id,
      ),
    );
    for (const m of migrations) {
      if (done.has(m.id)) continue;
      log(`migration ${m.id}`);
      await client.query('BEGIN');
      try {
        await client.query(m.sql);
        await client.query('INSERT INTO schema_migrations (id) VALUES ($1)', [m.id]);
        await client.query('COMMIT');
        applied.push(m.id);
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      }
    }
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [LOCK_KEY]).catch(() => undefined);
    client.release();
  }
  return applied;
}
