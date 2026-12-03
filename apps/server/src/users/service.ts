import { randomBytes } from 'node:crypto';
import type pg from 'pg';
import {
  PLAY_BLOCK_MESSAGES,
  PLAY_GAP_CAP_S,
  PAUSES,
  effectiveLimit,
  parisDay,
  playBlock,
  requestLimit,
  type MeUser,
  type PauseKind,
  type PlayBlock,
  type ResponsibleState,
} from '@casino/shared';
import type { Db } from '../db/pool';
import { AppError } from '../http-error';

type Queryable = Pick<pg.Pool, 'query'> | pg.PoolClient;

/** Appelé une seule fois à la création d'un compte, dans la même transaction (dotation de départ, etc.). */
export type OnUserCreated = (tx: pg.PoolClient, userId: string) => Promise<void>;

interface UserRow {
  id: string;
  kind: 'guest' | 'profile';
  display_name: string;
  glsc_pid: string | null;
  adult_at: Date | null;
  pause_until: Date | null;
  limit_minutes: number | null;
  limit_pending: number | null;
  limit_pending_at: Date | null;
  created_at: Date;
}

const USER_COLS =
  'id, kind, display_name, glsc_pid, adult_at, pause_until, limit_minutes, limit_pending, limit_pending_at, created_at';

export const randomGuestName = (): string => `Joueur-${randomBytes(3).toString('hex')}`;

/** Exécute `fn` dans une transaction (COMMIT, ou ROLLBACK si elle lève). */
export async function inTx<T>(db: Db, fn: (tx: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const out = await fn(client);
    await client.query('COMMIT');
    return out;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

export class UserService {
  constructor(
    private readonly db: Db,
    private readonly onCreated: OnUserCreated = async () => {},
  ) {}

  /** Nouvel invité, majeur déclaré (la case est obligatoire pour entrer). */
  async createGuest(name: string | null): Promise<string> {
    return inTx(this.db, async (tx) => {
      const { rows } = await tx.query<{ id: string }>(
        `INSERT INTO users (kind, display_name, adult_at) VALUES ('guest', $1, now()) RETURNING id`,
        [name ?? randomGuestName()],
      );
      const id = rows[0]!.id;
      await this.onCreated(tx, id);
      return id;
    });
  }

  /**
   * Connexion par le profil glsc.fr (déjà vérifié par le service de profils). Renvoie le compte à utiliser :
   *  - le compte déjà lié à ce profil (son pseudo suit celui du profil) ;
   *  - sinon, l'invité en cours devient ce profil et GARDE ses jetons ;
   *  - sinon, un nouveau compte (majorité à confirmer).
   * On ne fusionne jamais deux portefeuilles : un invité dont le profil a déjà un compte est simplement abandonné.
   */
  async loginWithGlsc(
    profile: { pid: string; name: string },
    current: string | null,
  ): Promise<string> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await inTx(this.db, async (tx) => {
          const linked = await tx.query<{ id: string }>(
            `UPDATE users SET display_name = $2, last_seen_at = now() WHERE glsc_pid = $1 RETURNING id`,
            [profile.pid, profile.name],
          );
          if (linked.rows[0]) return linked.rows[0].id;
          if (current) {
            const adopted = await tx.query<{ id: string }>(
              `UPDATE users SET kind = 'profile', glsc_pid = $2, display_name = $3, last_seen_at = now()
               WHERE id = $1 AND kind = 'guest' RETURNING id`,
              [current, profile.pid, profile.name],
            );
            if (adopted.rows[0]) return adopted.rows[0].id;
          }
          const { rows } = await tx.query<{ id: string }>(
            `INSERT INTO users (kind, display_name, glsc_pid) VALUES ('profile', $1, $2) RETURNING id`,
            [profile.name, profile.pid],
          );
          const id = rows[0]!.id;
          await this.onCreated(tx, id);
          return id;
        });
      } catch (err) {
        // Deux requêtes simultanées du même profil (deux onglets) : la seconde se heurte à l'unicité de glsc_pid,
        // on recommence et elle trouve le compte créé par la première.
        if ((err as { code?: string }).code === '23505' && attempt < 2) continue;
        throw err;
      }
    }
  }

  async get(userId: string, q: Queryable = this.db): Promise<UserRow | null> {
    const { rows } = await q.query<UserRow>(`SELECT ${USER_COLS} FROM users WHERE id = $1`, [
      userId,
    ]);
    return rows[0] ?? null;
  }

  async touchSeen(userId: string): Promise<void> {
    await this.db.query(
      `UPDATE users SET last_seen_at = now() WHERE id = $1 AND last_seen_at < now() - interval '5 minutes'`,
      [userId],
    );
  }

  /** Renomme un invité (le pseudo d'un profil vient de games.glsc.fr). */
  async rename(userId: string, name: string): Promise<void> {
    const { rowCount } = await this.db.query(
      `UPDATE users SET display_name = $2 WHERE id = $1 AND kind = 'guest'`,
      [userId, name],
    );
    if (!rowCount)
      throw new AppError(
        409,
        'ton pseudo est celui de ton profil glsc.fr : change-le sur games.glsc.fr/profil',
        'name_from_profile',
      );
  }

  async confirmAdult(userId: string): Promise<void> {
    await this.db.query('UPDATE users SET adult_at = COALESCE(adult_at, now()) WHERE id = $1', [
      userId,
    ]);
  }

  /** Pause volontaire, irrévocable : une pause plus longue en cours n'est jamais raccourcie. */
  async pause(userId: string, kind: PauseKind, now = Date.now()): Promise<void> {
    await this.db.query(
      `UPDATE users SET pause_until = GREATEST(COALESCE(pause_until, to_timestamp(0)), to_timestamp($2::double precision / 1000))
       WHERE id = $1`,
      [userId, now + PAUSES[kind]],
    );
  }

  /** Limite de temps quotidienne : plus stricte tout de suite, moins stricte au bout de 24 h. */
  async setLimit(userId: string, minutes: number | null, now = Date.now()): Promise<void> {
    await inTx(this.db, async (tx) => {
      const u = await this.get(userId, await this.lock(tx, userId));
      if (!u) return;
      const next = requestLimit(limitState(u), minutes, now);
      await tx.query(
        `UPDATE users SET limit_minutes = $2, limit_pending = $3,
           limit_pending_at = to_timestamp($4::double precision / 1000) WHERE id = $1`,
        [userId, next.current, next.pending ?? null, next.pendingAt],
      );
    });
  }

  private async lock(tx: pg.PoolClient, userId: string): Promise<pg.PoolClient> {
    await tx.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [userId]);
    return tx;
  }

  /**
   * Compte le temps de jeu (appelé à chaque action de jeu) : l'intervalle depuis l'action précédente, plafonné à
   * 2 minutes. Une seule instruction, donc atomique même avec deux onglets. Même règle que addPlayTime (shared).
   */
  async touchPlay(userId: string, q: Queryable = this.db, now = Date.now()): Promise<void> {
    await q.query(
      `INSERT INTO play_time (user_id, day, seconds, last_at)
       VALUES ($1, $2::date, 0, to_timestamp($3::double precision / 1000))
       ON CONFLICT (user_id, day) DO UPDATE SET
         seconds = play_time.seconds + LEAST($4::int, GREATEST(0,
           floor(extract(epoch FROM EXCLUDED.last_at - play_time.last_at))::int)),
         last_at = GREATEST(play_time.last_at, EXCLUDED.last_at)`,
      [userId, parisDay(now), now, PLAY_GAP_CAP_S],
    );
  }

  async playedToday(userId: string, q: Queryable = this.db, now = Date.now()): Promise<number> {
    const { rows } = await q.query<{ seconds: number }>(
      'SELECT seconds FROM play_time WHERE user_id = $1 AND day = $2::date',
      [userId, parisDay(now)],
    );
    return rows[0]?.seconds ?? 0;
  }

  async responsible(userId: string, now = Date.now()): Promise<ResponsibleState | null> {
    const u = await this.get(userId);
    if (!u) return null;
    return responsibleState(u, await this.playedToday(userId, this.db, now), now);
  }

  /** Lève une erreur 403 explicite si le joueur ne peut pas jouer maintenant (majorité, pause, limite). */
  async assertCanPlay(userId: string, q: Queryable = this.db, now = Date.now()): Promise<void> {
    const u = await this.get(userId, q);
    if (!u) throw new AppError(401, 'connexion requise', 'unauthorized');
    const block = responsibleState(u, await this.playedToday(userId, q, now), now).block;
    if (block) throw new AppError(403, PLAY_BLOCK_MESSAGES[block], block);
  }
}

function limitState(u: UserRow) {
  return {
    current: u.limit_minutes,
    pending: u.limit_pending_at ? u.limit_pending : undefined,
    pendingAt: u.limit_pending_at?.getTime() ?? null,
  };
}

export function responsibleState(u: UserRow, played: number, now: number): ResponsibleState {
  const ls = limitState(u);
  const limit = effectiveLimit(ls, now);
  const pendingActive = ls.pendingAt !== null && now < ls.pendingAt;
  const pauseUntil = u.pause_until && u.pause_until.getTime() > now ? u.pause_until : null;
  const block: PlayBlock | null = playBlock(
    {
      adult: u.adult_at !== null,
      pauseUntil: pauseUntil?.getTime() ?? null,
      limitMinutes: limit,
      playedTodaySeconds: played,
    },
    now,
  );
  return {
    pauseUntil: pauseUntil?.toISOString() ?? null,
    limitMinutes: limit,
    pendingLimit: pendingActive
      ? { minutes: ls.pending ?? null, at: new Date(ls.pendingAt!).toISOString() }
      : null,
    playedTodaySeconds: played,
    block,
  };
}

export const toMeUser = (u: UserRow): MeUser => ({
  id: u.id,
  name: u.display_name,
  kind: u.kind,
  adult: u.adult_at !== null,
  createdAt: u.created_at.toISOString(),
});
