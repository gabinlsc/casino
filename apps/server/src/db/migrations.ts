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
  {
    id: '002_users_sessions',
    sql: `
      -- Joueur : invité (cookie seulement) ou rattaché à un profil glsc.fr (glsc_pid). Aucune donnée d'identité civile.
      CREATE TABLE users (
        id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        kind              text NOT NULL CHECK (kind IN ('guest', 'profile')),
        display_name      text NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 24),
        glsc_pid          text UNIQUE CHECK (glsc_pid ~ '^[0-9a-f]{16}$'),
        -- Déclaration de majorité (date) : sans elle, ni jeu ni bonus.
        adult_at          timestamptz,
        -- Jeu responsable : pause volontaire et limite de temps quotidienne (minutes).
        pause_until       timestamptz,
        limit_minutes     integer CHECK (limit_minutes > 0),
        limit_pending     integer CHECK (limit_pending > 0),
        limit_pending_at  timestamptz,
        created_at        timestamptz NOT NULL DEFAULT now(),
        last_seen_at      timestamptz NOT NULL DEFAULT now(),
        CHECK ((kind = 'profile') = (glsc_pid IS NOT NULL))
      );
      CREATE INDEX users_guest_seen_idx ON users (last_seen_at) WHERE kind = 'guest';

      -- Sessions : seul le hash SHA-256 du jeton est stocké.
      CREATE TABLE sessions (
        token_hash  bytea PRIMARY KEY,
        user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at  timestamptz NOT NULL DEFAULT now(),
        expires_at  timestamptz NOT NULL
      );
      CREATE INDEX sessions_user_idx ON sessions (user_id);
      CREATE INDEX sessions_expiry_idx ON sessions (expires_at);

      -- Temps de jeu par jour (heure de Paris) : limite quotidienne et rappel horaire.
      CREATE TABLE play_time (
        user_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        day      date NOT NULL,
        seconds  integer NOT NULL DEFAULT 0 CHECK (seconds >= 0),
        last_at  timestamptz NOT NULL,
        PRIMARY KEY (user_id, day)
      );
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
