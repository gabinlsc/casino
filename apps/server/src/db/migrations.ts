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
  {
    id: '003_ledger_rounds',
    sql: `
      -- ===== Grand livre en partie double =====
      -- Chaque mouvement de jetons est une transaction (ledger_tx) d'au moins deux écritures (ledger_entries) dont
      -- la somme vaut EXACTEMENT zéro. Le compte « bonus » est le seul à créer des jetons (il devient négatif) :
      -- la somme de tous les comptes vaut donc toujours 0, et le total de jetons en circulation = −solde du bonus.
      CREATE TABLE ledger_accounts (
        id          bigserial PRIMARY KEY,
        kind        text NOT NULL CHECK (kind IN ('player', 'escrow', 'house', 'bonus', 'table')),
        user_id     uuid REFERENCES users(id) ON DELETE SET NULL,
        ref         text,
        balance     bigint NOT NULL DEFAULT 0,
        created_at  timestamptz NOT NULL DEFAULT now(),
        closed_at   timestamptz,
        -- Seuls la maison et le bonus peuvent être négatifs : un joueur, un séquestre ou une table, jamais.
        CONSTRAINT ledger_accounts_non_negative CHECK (kind IN ('house', 'bonus') OR balance >= 0),
        UNIQUE (kind, ref)
      );
      CREATE UNIQUE INDEX ledger_accounts_user_kind ON ledger_accounts (user_id, kind) WHERE user_id IS NOT NULL;
      INSERT INTO ledger_accounts (kind, ref) VALUES ('house', 'house'), ('bonus', 'bonus');

      CREATE TABLE ledger_tx (
        id          bigserial PRIMARY KEY,
        -- Rejouer une requête (réponse perdue, double clic, deux onglets) ne mouvemente jamais deux fois.
        idem_key    text NOT NULL UNIQUE,
        kind        text NOT NULL,
        round_id    bigint,
        meta        jsonb NOT NULL DEFAULT '{}',
        created_at  timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX ledger_tx_round_idx ON ledger_tx (round_id) WHERE round_id IS NOT NULL;

      CREATE TABLE ledger_entries (
        id             bigserial PRIMARY KEY,
        tx_id          bigint NOT NULL REFERENCES ledger_tx(id),
        account_id     bigint NOT NULL REFERENCES ledger_accounts(id),
        amount         bigint NOT NULL CHECK (amount <> 0),
        balance_after  bigint NOT NULL
      );
      CREATE INDEX ledger_entries_account_idx ON ledger_entries (account_id, id);
      CREATE INDEX ledger_entries_tx_idx ON ledger_entries (tx_id);

      -- Contrôle à la validation (COMMIT) : chaque transaction est équilibrée, sinon tout est annulé.
      CREATE FUNCTION ledger_check_balanced() RETURNS trigger LANGUAGE plpgsql AS $fn$
      DECLARE s numeric; n integer;
      BEGIN
        SELECT COALESCE(sum(amount), 0), count(*) INTO s, n FROM ledger_entries WHERE tx_id = NEW.tx_id;
        IF s <> 0 OR n < 2 THEN
          RAISE EXCEPTION 'transaction % déséquilibrée (somme %, % écritures)', NEW.tx_id, s, n
            USING ERRCODE = 'check_violation';
        END IF;
        RETURN NULL;
      END $fn$;
      CREATE CONSTRAINT TRIGGER ledger_entries_balanced AFTER INSERT ON ledger_entries
        DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ledger_check_balanced();

      -- Chaînage : le solde après chaque écriture = solde après l'écriture précédente du compte + montant.
      CREATE FUNCTION ledger_check_chain() RETURNS trigger LANGUAGE plpgsql AS $fn$
      DECLARE prev bigint;
      BEGIN
        SELECT balance_after INTO prev FROM ledger_entries
          WHERE account_id = NEW.account_id AND id < NEW.id ORDER BY id DESC LIMIT 1;
        IF COALESCE(prev, 0) + NEW.amount <> NEW.balance_after THEN
          RAISE EXCEPTION 'écriture % : solde % + % <> %', NEW.id, COALESCE(prev, 0), NEW.amount, NEW.balance_after
            USING ERRCODE = 'check_violation';
        END IF;
        RETURN NULL;
      END $fn$;
      CREATE CONSTRAINT TRIGGER ledger_entries_chain AFTER INSERT ON ledger_entries
        DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ledger_check_chain();

      -- Aucun solde ne bouge sans écriture : à la validation, le solde d'un compte modifié est celui de sa dernière
      -- écriture. Une mise à jour directe de « balance » (bug, requête manuelle) fait échouer la transaction.
      CREATE FUNCTION ledger_check_account() RETURNS trigger LANGUAGE plpgsql AS $fn$
      DECLARE cur bigint; last bigint;
      BEGIN
        SELECT balance INTO cur FROM ledger_accounts WHERE id = NEW.id;
        SELECT balance_after INTO last FROM ledger_entries WHERE account_id = NEW.id ORDER BY id DESC LIMIT 1;
        IF cur <> COALESCE(last, 0) THEN
          RAISE EXCEPTION 'compte % : solde % sans écriture correspondante (%)', NEW.id, cur, COALESCE(last, 0)
            USING ERRCODE = 'check_violation';
        END IF;
        RETURN NULL;
      END $fn$;
      CREATE CONSTRAINT TRIGGER ledger_accounts_match_entries AFTER INSERT OR UPDATE OF balance ON ledger_accounts
        DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ledger_check_account();

      -- Le grand livre est en ajout seul : aucune écriture ne se modifie ni ne s'efface.
      CREATE FUNCTION ledger_append_only() RETURNS trigger LANGUAGE plpgsql AS $fn$
      BEGIN
        RAISE EXCEPTION 'le grand livre est en ajout seul (% interdit sur %)', TG_OP, TG_TABLE_NAME
          USING ERRCODE = 'insufficient_privilege';
      END $fn$;
      CREATE TRIGGER ledger_entries_append_only BEFORE UPDATE OR DELETE ON ledger_entries
        FOR EACH ROW EXECUTE FUNCTION ledger_append_only();
      CREATE TRIGGER ledger_tx_append_only BEFORE UPDATE OR DELETE ON ledger_tx
        FOR EACH ROW EXECUTE FUNCTION ledger_append_only();
      CREATE TRIGGER ledger_entries_no_truncate BEFORE TRUNCATE ON ledger_entries
        FOR EACH STATEMENT EXECUTE FUNCTION ledger_append_only();
      CREATE TRIGGER ledger_tx_no_truncate BEFORE TRUNCATE ON ledger_tx
        FOR EACH STATEMENT EXECUTE FUNCTION ledger_append_only();

      -- ===== Manches de jeu =====
      -- La mise part du compte du joueur vers son séquestre à l'ouverture ; au règlement, le séquestre va à la maison
      -- et la maison paie le gain. Une manche restée ouverte (panne) est reprise au démarrage : terminée si son
      -- issue est déjà déterminée, sinon remboursée.
      CREATE TABLE rounds (
        id          bigserial PRIMARY KEY,
        user_id     uuid REFERENCES users(id) ON DELETE SET NULL,
        game        text NOT NULL,
        status      text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'settled', 'refunded')),
        stake       bigint NOT NULL CHECK (stake >= 0),
        payout      bigint CHECK (payout >= 0),
        idem_key    text NOT NULL UNIQUE,
        state       jsonb NOT NULL DEFAULT '{}',
        created_at  timestamptz NOT NULL DEFAULT now(),
        updated_at  timestamptz NOT NULL DEFAULT now(),
        settled_at  timestamptz,
        CHECK ((status = 'open') = (settled_at IS NULL)),
        CHECK (status <> 'settled' OR payout IS NOT NULL)
      );
      CREATE INDEX rounds_open_idx ON rounds (updated_at) WHERE status = 'open';
      CREATE INDEX rounds_user_idx ON rounds (user_id, id DESC);

      -- ===== Bonus quotidien (série) =====
      CREATE TABLE daily_claims (
        user_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        day      date NOT NULL,
        streak   integer NOT NULL CHECK (streak >= 1),
        amount   bigint NOT NULL CHECK (amount > 0),
        PRIMARY KEY (user_id, day)
      );
    `,
  },
  {
    id: '004_fair',
    sql: `
      -- ===== Équité prouvable =====
      -- Graine serveur du joueur : chiffrée au repos (AES-256-GCM) tant qu'elle sert ; seule son empreinte SHA-256
      -- est montrée. À la rotation, elle est révélée (en clair) et une nouvelle graine prend le relais (nonce 0).
      CREATE TABLE fair_seeds (
        id               bigserial PRIMARY KEY,
        user_id          uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        server_seed_enc  bytea NOT NULL,
        server_hash      text NOT NULL,
        client_seed      text NOT NULL,
        nonce            bigint NOT NULL DEFAULT 0 CHECK (nonce >= 0),
        created_at       timestamptz NOT NULL DEFAULT now(),
        revealed_at      timestamptz,
        server_seed      text,
        CHECK ((revealed_at IS NULL) = (server_seed IS NULL))
      );
      CREATE UNIQUE INDEX fair_seeds_active ON fair_seeds (user_id) WHERE revealed_at IS NULL;
      CREATE INDEX fair_seeds_user_idx ON fair_seeds (user_id, id DESC);

      -- Graine engagée d'une manche de table partagée (roulette en direct, crash, blackjack en direct, poker) :
      -- l'empreinte est publiée avant les mises, la graine révélée à la fin de la manche.
      CREATE TABLE fair_commits (
        id               bigserial PRIMARY KEY,
        game             text NOT NULL,
        server_seed_enc  bytea NOT NULL,
        server_hash      text NOT NULL,
        created_at       timestamptz NOT NULL DEFAULT now(),
        revealed_at      timestamptz,
        server_seed      text,
        CHECK ((revealed_at IS NULL) = (server_seed IS NULL))
      );
    `,
  },
  {
    id: '005_games',
    sql: `
      -- ===== Parties jouées (classements, statistiques) =====
      -- Une ligne par manche réglée de jeu contre la maison ; jamais pour l'entraînement.
      CREATE TABLE plays (
        id          bigserial PRIMARY KEY,
        user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        round_id    bigint NOT NULL UNIQUE REFERENCES rounds(id),
        game        text NOT NULL,
        stake       bigint NOT NULL CHECK (stake > 0),
        payout      bigint NOT NULL CHECK (payout >= 0),
        created_at  timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX plays_game_time_idx ON plays (game, created_at);
      CREATE INDEX plays_user_time_idx ON plays (user_id, created_at);

      -- ===== Entraînement : 5 parties gratuites par jeu, à vie =====
      CREATE TABLE training_counts (
        user_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        game     text NOT NULL,
        used     integer NOT NULL CHECK (used BETWEEN 1 AND 5),
        PRIMARY KEY (user_id, game)
      );
    `,
  },
  {
    id: '006_step_training',
    sql: `
      -- ===== Manche d'entraînement en cours d'un jeu en plusieurs décisions (une par joueur et par jeu) =====
      CREATE TABLE training_rounds (
        user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        game        text NOT NULL,
        state       jsonb NOT NULL,
        updated_at  timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (user_id, game)
      );
    `,
  },
  {
    id: '007_live_chat',
    sql: `
      -- ===== Salon des tables en direct (conservé 30 jours, supprimé avec le compte) =====
      CREATE TABLE chat_messages (
        id          bigserial PRIMARY KEY,
        room        text NOT NULL,
        user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        text        text NOT NULL,
        created_at  timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX chat_messages_room_idx ON chat_messages (room, id DESC);
      CREATE INDEX chat_messages_user_idx ON chat_messages (user_id);
      CREATE INDEX chat_messages_created_idx ON chat_messages (created_at);
      -- Manche de table partagée annulée (arrêt du serveur avant le tirage, mises remboursées) : graine publiée,
      -- mais aucun tirage n'a eu lieu.
      ALTER TABLE fair_commits ADD COLUMN voided boolean NOT NULL DEFAULT false;
    `,
  },
  {
    id: '008_poker',
    sql: `
      -- ===== Poker : historique des mains (90 jours), empreinte d'IP par joueur et par main (anti-collusion) =====
      CREATE TABLE poker_hands (
        id          bigint PRIMARY KEY REFERENCES fair_commits(id),
        game        text NOT NULL,
        table_id    text NOT NULL,
        table_name  text NOT NULL,
        data        jsonb NOT NULL,
        created_at  timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX poker_hands_created_idx ON poker_hands (created_at);
      CREATE TABLE poker_hand_players (
        hand_id     bigint NOT NULL REFERENCES poker_hands(id) ON DELETE CASCADE,
        user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        seat        smallint NOT NULL,
        net         bigint NOT NULL,
        ip_tag      text NOT NULL,
        PRIMARY KEY (hand_id, user_id)
      );
      CREATE INDEX poker_hand_players_user_idx ON poker_hand_players (user_id, hand_id DESC);
      -- Signalements de « chip dumping » : un joueur perd de façon répétée au profit du même adversaire.
      CREATE TABLE poker_flags (
        id          bigserial PRIMARY KEY,
        loser_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        winner_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        amount      bigint NOT NULL,
        hands       integer NOT NULL,
        reason      text NOT NULL,
        created_at  timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX poker_flags_created_idx ON poker_flags (created_at);
    `,
  },
  {
    id: '009_social',
    sql: `
      -- ===== Résultats pour games.glsc.fr : boîte d'envoi (écrite une seule fois dans results.jsonl) =====
      -- Une « partie » au sens de games.glsc.fr : la séance d'un profil sur un jeu (parties enchaînées sans pause de
      -- plus de 10 minutes, une heure au plus), ou un Sit & Go entier. Jamais l'entraînement, jamais les invités.
      CREATE TABLE results_outbox (
        id          bigserial PRIMARY KEY,
        record      jsonb NOT NULL,
        created_at  timestamptz NOT NULL DEFAULT now(),
        written_at  timestamptz
      );
      CREATE INDEX results_outbox_pending_idx ON results_outbox (id) WHERE written_at IS NULL;
      ALTER TABLE plays ADD COLUMN exported bigint REFERENCES results_outbox(id);
      -- Place obtenue (Sit & Go).
      ALTER TABLE plays ADD COLUMN place smallint CHECK (place >= 1);
      CREATE INDEX plays_unexported_idx ON plays (user_id, game, created_at) WHERE exported IS NULL;
      CREATE INDEX plays_time_idx ON plays (created_at);

      -- ===== Défis du jour et succès : récompense touchée (une fois) =====
      CREATE TABLE challenge_claims (
        user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        day        date NOT NULL,
        challenge  text NOT NULL,
        reward     bigint NOT NULL CHECK (reward > 0),
        PRIMARY KEY (user_id, day, challenge)
      );
      CREATE TABLE achievement_claims (
        user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        achievement  text NOT NULL,
        reward       bigint NOT NULL CHECK (reward > 0),
        claimed_at   timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (user_id, achievement)
      );

      -- ===== Saisons mensuelles (heure de Paris) et palmarès =====
      CREATE TABLE seasons (
        month       text PRIMARY KEY CHECK (month ~ '^[0-9]{4}-[0-9]{2}$'),
        started_at  timestamptz NOT NULL DEFAULT now(),
        closed_at   timestamptz
      );
      CREATE TABLE season_ranks (
        month    text NOT NULL REFERENCES seasons(month),
        rank     integer NOT NULL CHECK (rank >= 1),
        user_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name     text NOT NULL,
        chips    bigint NOT NULL,
        PRIMARY KEY (month, user_id)
      );
    `,
  },
  {
    id: '010_house_shards',
    sql: `
      -- La maison est répartie en 16 comptes (« house », « house:1 » … « house:15 ») : chaque manche réglée ne
      -- verrouille que l'un d'eux (selon son numéro), au lieu de mettre toutes les parties en file sur une seule ligne.
      -- Le total de la maison est la somme de ces comptes ; l'audit (somme de tous les comptes = 0) ne change pas.
      INSERT INTO ledger_accounts (kind, ref)
      SELECT 'house', 'house:' || n FROM generate_series(1, 15) AS n;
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
