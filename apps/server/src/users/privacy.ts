import type pg from 'pg';
import type { Db } from '../db/pool';
import { inTx } from './service';

/**
 * Droits RGPD du joueur : export de ses données (art. 15 et 20), effacement (art. 17), conservation limitée (art. 5).
 * Chaque fonctionnalité qui stocke une donnée personnelle s'enregistre ici (export, suppression, purge) : rien ne
 * peut être oublié par construction.
 */

/** Un compte invité sans visite depuis ce délai est inaccessible (cookie perdu ou effacé) : il est supprimé. */
export const ORPHAN_GUEST_DAYS = 30;
/** Historique du temps de jeu conservé (limite quotidienne, rappel horaire). */
export const PLAY_TIME_RETENTION_DAYS = 90;

export interface PrivacyPart {
  /** Section ajoutée à l'export. */
  export?: (db: Db, userId: string) => Promise<Record<string, unknown>>;
  /** Appelé dans la transaction de suppression, AVANT la suppression de la ligne `users`. */
  erase?: (tx: pg.PoolClient, userId: string) => Promise<void>;
  /** Purge périodique : renvoie le nombre de lignes traitées. */
  purge?: (db: Db) => Promise<number>;
}

export class PrivacyService {
  private readonly parts: PrivacyPart[] = [];

  constructor(private readonly db: Db) {}

  register(part: PrivacyPart): void {
    this.parts.push(part);
  }

  async export(userId: string): Promise<Record<string, unknown>> {
    const one = async <T extends object>(sql: string) =>
      (await this.db.query<T>(sql, [userId])).rows;
    const [account] = await one<Record<string, unknown>>(
      `SELECT id, kind, display_name, glsc_pid AS glsc_profile_id, adult_at AS adult_declared_at, pause_until,
              limit_minutes, limit_pending, limit_pending_at, created_at, last_seen_at
       FROM users WHERE id = $1`,
    );
    const out: Record<string, unknown> = {
      exportedAt: new Date().toISOString(),
      about:
        'Données de ton compte CASINO (https://casino.glsc.fr). Les jetons sont virtuels et n’ont aucune valeur. ' +
        'Questions : pro@glsc.fr.',
      account: account ?? null,
      sessions: await one(
        'SELECT created_at, expires_at FROM sessions WHERE user_id = $1 ORDER BY created_at',
      ),
      playTime: await one('SELECT day, seconds FROM play_time WHERE user_id = $1 ORDER BY day'),
    };
    for (const p of this.parts) if (p.export) Object.assign(out, await p.export(this.db, userId));
    return out;
  }

  /** Supprime le compte et tout ce qui le relie au joueur (une seule transaction). */
  async erase(userId: string): Promise<void> {
    await inTx(this.db, async (tx) => {
      const { rowCount } = await tx.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [userId]);
      if (!rowCount) return;
      for (const p of this.parts) if (p.erase) await p.erase(tx, userId);
      await tx.query('DELETE FROM users WHERE id = $1', [userId]); // sessions et temps de jeu : ON DELETE CASCADE
    });
  }

  /** Conservation limitée : sessions expirées, invités inaccessibles, historique ancien. */
  async purge(): Promise<Record<string, number>> {
    const sessions =
      (await this.db.query('DELETE FROM sessions WHERE expires_at <= now()')).rowCount ?? 0;
    const playTime =
      (
        await this.db.query(
          `DELETE FROM play_time WHERE day < (now() AT TIME ZONE 'Europe/Paris')::date - $1::int`,
          [PLAY_TIME_RETENTION_DAYS],
        )
      ).rowCount ?? 0;
    const { rows } = await this.db.query<{ id: string }>(
      `SELECT u.id FROM users u
       WHERE u.kind = 'guest' AND u.last_seen_at < now() - make_interval(days => $1)
         AND NOT EXISTS (SELECT 1 FROM sessions s WHERE s.user_id = u.id AND s.expires_at > now())
       LIMIT 500`,
      [ORPHAN_GUEST_DAYS],
    );
    for (const r of rows) await this.erase(r.id);
    const out: Record<string, number> = { sessions, playTime, guests: rows.length };
    for (const [i, p] of this.parts.entries())
      if (p.purge) out[`part${i}`] = await p.purge(this.db);
    return out;
  }
}
