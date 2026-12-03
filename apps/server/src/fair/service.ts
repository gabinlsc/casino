import type pg from 'pg';
import {
  fairDraws,
  hashSeed,
  roundClientSeed,
  roundDraws,
  type Draws,
  type FairCommitView,
  type FairState,
  type RevealedSeed,
} from '@casino/shared';
import type { Db } from '../db/pool';
import { AppError } from '../http-error';
import { inTx } from '../users/service';
import { deriveKey, newClientSeed, newServerSeed, seal, unseal } from './seal';

type Q = Pick<pg.PoolClient, 'query'>;

/** Ce qu'une partie solo enregistre pour être vérifiable : quelle graine, quel nonce. */
export interface FairRef {
  seedId: number;
  serverHash: string;
  clientSeed: string;
  nonce: number;
}

export interface SoloDraw extends FairRef {
  draws: Draws;
}

export interface Commit {
  id: number;
  game: string;
  serverHash: string;
}

const REVEALED_SHOWN = 20;

/**
 * Graines du joueur (parties solo) et graines engagées (tables partagées).
 *
 * Partie solo : `next(tx, userId)` dans la transaction de la mise. Le nonce est incrémenté par un UPDATE qui verrouille
 * la graine jusqu'au COMMIT : une rotation ne peut pas s'intercaler, et deux mises n'ont jamais le même nonce.
 * La rotation est refusée tant qu'une partie du joueur est en cours (sinon la graine révélée dévoilerait la suite :
 * position des mines, prochaines cartes…).
 */
export class FairService {
  private readonly key: Buffer;

  constructor(
    private readonly db: Db,
    secret: string,
  ) {
    this.key = deriveKey(secret, 'fair-seed-v1');
  }

  private async insertSeed(q: Q, userId: string, clientSeed: string): Promise<void> {
    const seed = newServerSeed();
    await q.query(
      `INSERT INTO fair_seeds (user_id, server_seed_enc, server_hash, client_seed) VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id) WHERE revealed_at IS NULL DO NOTHING`,
      [userId, seal(this.key, seed), hashSeed(seed), clientSeed],
    );
  }

  /** Graine active du joueur (créée à la première demande). */
  private async active(
    q: Q,
    userId: string,
  ): Promise<{ id: number; server_hash: string; client_seed: string; nonce: number }> {
    for (let i = 0; i < 2; i++) {
      const { rows } = await q.query<{
        id: number;
        server_hash: string;
        client_seed: string;
        nonce: number;
      }>(
        `SELECT id, server_hash, client_seed, nonce FROM fair_seeds WHERE user_id = $1 AND revealed_at IS NULL`,
        [userId],
      );
      if (rows[0]) return rows[0];
      await this.insertSeed(q, userId, newClientSeed());
    }
    /* c8 ignore next */
    throw new Error('graine introuvable');
  }

  async state(userId: string): Promise<FairState> {
    const a = await this.active(this.db, userId);
    const { rows } = await this.db.query<{
      server_seed: string;
      server_hash: string;
      client_seed: string;
      nonce: number;
      created_at: Date;
      revealed_at: Date;
    }>(
      `SELECT server_seed, server_hash, client_seed, nonce, created_at, revealed_at FROM fair_seeds
       WHERE user_id = $1 AND revealed_at IS NOT NULL ORDER BY id DESC LIMIT ${REVEALED_SHOWN}`,
      [userId],
    );
    return {
      serverHash: a.server_hash,
      clientSeed: a.client_seed,
      nonce: a.nonce,
      revealed: rows.map((r): RevealedSeed => ({
        serverSeed: r.server_seed,
        serverHash: r.server_hash,
        clientSeed: r.client_seed,
        nonces: r.nonce,
        createdAt: r.created_at.toISOString(),
        revealedAt: r.revealed_at.toISOString(),
      })),
    };
  }

  /** Tirages de la prochaine partie solo, dans la transaction de la mise. */
  async next(tx: pg.PoolClient, userId: string): Promise<SoloDraw> {
    await this.active(tx, userId);
    const { rows } = await tx.query<{
      id: number;
      server_seed_enc: Buffer;
      server_hash: string;
      client_seed: string;
      nonce: number;
    }>(
      `UPDATE fair_seeds SET nonce = nonce + 1 WHERE user_id = $1 AND revealed_at IS NULL
       RETURNING id, server_seed_enc, server_hash, client_seed, nonce - 1 AS nonce`,
      [userId],
    );
    const r = rows[0]!;
    const serverSeed = unseal(this.key, r.server_seed_enc);
    return {
      seedId: r.id,
      serverHash: r.server_hash,
      clientSeed: r.client_seed,
      nonce: r.nonce,
      draws: fairDraws(serverSeed, r.client_seed, r.nonce),
    };
  }

  /** Révèle la graine en cours et en engage une nouvelle (nonce 0), avec une nouvelle graine client si fournie. */
  async rotate(userId: string, clientSeed?: string): Promise<FairState> {
    await inTx(this.db, async (tx) => {
      await this.active(tx, userId);
      const { rows } = await tx.query<{ id: number; server_seed_enc: Buffer; client_seed: string }>(
        `SELECT id, server_seed_enc, client_seed FROM fair_seeds
         WHERE user_id = $1 AND revealed_at IS NULL FOR UPDATE`,
        [userId],
      );
      const cur = rows[0];
      if (!cur) throw new AppError(409, 'rotation déjà en cours', 'busy');
      const open = await tx.query(
        `SELECT 1 FROM rounds WHERE user_id = $1 AND status = 'open' LIMIT 1`,
        [userId],
      );
      if (open.rowCount)
        throw new AppError(409, 'termine d’abord ta partie en cours', 'round_in_progress');
      await tx.query('UPDATE fair_seeds SET revealed_at = now(), server_seed = $2 WHERE id = $1', [
        cur.id,
        unseal(this.key, cur.server_seed_enc),
      ]);
      await this.insertSeed(tx, userId, clientSeed ?? cur.client_seed);
    });
    return this.state(userId);
  }

  /** Graine révélée (si elle l'est) d'une partie solo passée, pour la vérification. */
  async revealedSeed(q: Q, seedId: number): Promise<string | null> {
    const { rows } = await q.query<{ server_seed: string | null }>(
      'SELECT server_seed FROM fair_seeds WHERE id = $1',
      [seedId],
    );
    return rows[0]?.server_seed ?? null;
  }

  // ---------- Tables partagées ----------

  /** Engage la graine d'une nouvelle manche : l'empreinte est publiée avant les mises. */
  async commit(game: string, q: Q = this.db): Promise<Commit> {
    const seed = newServerSeed();
    const { rows } = await q.query<{ id: number }>(
      'INSERT INTO fair_commits (game, server_seed_enc, server_hash) VALUES ($1, $2, $3) RETURNING id',
      [game, seal(this.key, seed), hashSeed(seed)],
    );
    return { id: rows[0]!.id, game, serverHash: hashSeed(seed) };
  }

  /** Tirages de la manche engagée (côté serveur, avant la révélation). */
  async drawsFor(commit: Commit, q: Q = this.db): Promise<Draws> {
    const { rows } = await q.query<{ server_seed_enc: Buffer }>(
      'SELECT server_seed_enc FROM fair_commits WHERE id = $1',
      [commit.id],
    );
    if (!rows[0]) throw new AppError(404, 'manche introuvable', 'no_commit');
    return roundDraws(unseal(this.key, rows[0].server_seed_enc), commit.game, commit.id);
  }

  /** Révèle la graine à la fin de la manche (idempotent). */
  async reveal(id: number, q: Q = this.db): Promise<string> {
    const { rows } = await q.query<{ server_seed_enc: Buffer; server_seed: string | null }>(
      'SELECT server_seed_enc, server_seed FROM fair_commits WHERE id = $1',
      [id],
    );
    const r = rows[0];
    if (!r) throw new AppError(404, 'manche introuvable', 'no_commit');
    if (r.server_seed) return r.server_seed;
    const seed = unseal(this.key, r.server_seed_enc);
    await q.query(
      'UPDATE fair_commits SET revealed_at = now(), server_seed = $2 WHERE id = $1 AND revealed_at IS NULL',
      [id, seed],
    );
    return seed;
  }

  /** Vue publique d'une manche partagée : la graine n'apparaît qu'une fois révélée. */
  async commitView(id: number): Promise<FairCommitView | null> {
    const { rows } = await this.db.query<{
      id: number;
      game: string;
      server_hash: string;
      server_seed: string | null;
      voided: boolean;
      created_at: Date;
    }>(
      'SELECT id, game, server_hash, server_seed, voided, created_at FROM fair_commits WHERE id = $1',
      [id],
    );
    const r = rows[0];
    if (!r) return null;
    return {
      id: r.id,
      game: r.game,
      serverHash: r.server_hash,
      serverSeed: r.server_seed,
      clientSeed: roundClientSeed(r.game, r.id),
      voided: r.voided,
      createdAt: r.created_at.toISOString(),
    };
  }

  /** Export RGPD : graines révélées et empreinte de la graine en cours (jamais la graine elle-même). */
  async exportFor(userId: string): Promise<Record<string, unknown>> {
    const { rows } = await this.db.query(
      `SELECT server_hash, server_seed, client_seed, nonce, created_at, revealed_at FROM fair_seeds
       WHERE user_id = $1 ORDER BY id`,
      [userId],
    );
    return { fairSeeds: rows };
  }
}
