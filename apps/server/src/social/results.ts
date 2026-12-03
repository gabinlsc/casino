import { mkdir, open, appendFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type pg from 'pg';
import type { Db } from '../db/pool';
import { inTx } from '../users/service';

/** Format commun des jeux de glsc.fr (une ligne JSON par partie dans results.jsonl). */
export interface GameRecord {
  v: 1;
  /** Fin de la partie (secondes Unix). */
  t: number;
  game: 'casino';
  /** Jeu du casino (identifiant du catalogue). */
  mode: string;
  players: {
    name: string;
    pid?: string;
    bot: false;
    rank: number;
    won: boolean;
    /** Gain net en jetons. */
    score: number;
  }[];
}

/** Une séance se clôt après 10 minutes sans partie sur ce jeu, ou au plus tard une heure après sa première partie. */
export const SESSION_IDLE_MS = 10 * 60_000;
export const SESSION_MAX_MS = 60 * 60_000;

/** Fin du fichier relue au démarrage : les lignes déjà écrites (identifiant) ne le sont jamais deux fois. */
const TAIL_BYTES = 256 * 1024;

interface PlayRow {
  user_id: string;
  name: string;
  pid: string;
  stake: number;
  payout: number;
  place: number | null;
  at: Date;
}

const toPlayer = (p: { name: string; pid: string }, rank: number, net: number) => ({
  name: p.name,
  pid: p.pid,
  bot: false as const,
  rank,
  won: false,
  score: net,
});

/**
 * Résultats pour games.glsc.fr. Les parties réelles des profils glsc.fr (jamais l'entraînement, jamais les invités)
 * passent par une boîte d'envoi en base, écrite dans la même transaction que le jeu ; un écrivain unique les ajoute
 * ensuite au fichier, chacune une seule fois (identifiant `casino:<n>` relu au redémarrage).
 */
export class ResultsService {
  constructor(
    private readonly db: Db,
    private readonly file: string | undefined,
  ) {}

  get enabled(): boolean {
    return !!this.file;
  }

  private async enqueue(tx: pg.PoolClient, rec: GameRecord, roundIds: number[]): Promise<void> {
    const { rows } = await tx.query<{ id: string }>(
      'INSERT INTO results_outbox (record) VALUES ($1) RETURNING id',
      [rec],
    );
    await tx.query('UPDATE plays SET exported = $1 WHERE round_id = ANY($2::bigint[])', [
      rows[0]!.id,
      roundIds,
    ]);
  }

  /** Sit & Go terminé (dans la transaction des prix) : une partie, tous les profils classés par place. */
  async tournament(tx: pg.PoolClient, roundIds: number[], now = Date.now()): Promise<void> {
    if (!this.enabled) return;
    const { rows } = await tx.query<PlayRow & { round_id: string }>(
      `SELECT p.round_id, p.user_id, u.display_name AS name, u.glsc_pid AS pid, p.stake, p.payout, p.place,
              p.created_at AS at
       FROM plays p JOIN users u ON u.id = p.user_id
       WHERE p.round_id = ANY($1::bigint[]) AND u.kind = 'profile' AND p.exported IS NULL
       ORDER BY p.place`,
      [roundIds],
    );
    if (!rows.length) return;
    await this.enqueue(
      tx,
      {
        v: 1,
        t: Math.floor(now / 1000),
        game: 'casino',
        mode: 'poker-sng',
        players: rows.map((r) => ({
          ...toPlayer(r, r.place ?? 0, Number(r.payout) - Number(r.stake)),
          won: r.place === 1,
        })),
      },
      rows.map((r) => Number(r.round_id)),
    );
  }

  /**
   * Clôt les séances terminées : pour chaque profil et chaque jeu (hors Sit & Go, déjà compté), les parties non
   * encore envoyées deviennent une seule partie (gain net, gagnée si positif). Renvoie le nombre de séances closes.
   */
  async closeSessions(now = Date.now()): Promise<number> {
    if (!this.enabled) return 0;
    const { rows: due } = await this.db.query<{ user_id: string; game: string }>(
      `SELECT p.user_id, p.game FROM plays p JOIN users u ON u.id = p.user_id AND u.kind = 'profile'
       WHERE p.exported IS NULL AND p.game <> 'poker-sng'
       GROUP BY p.user_id, p.game
       HAVING max(p.created_at) < $1 OR min(p.created_at) < $2`,
      [new Date(now - SESSION_IDLE_MS), new Date(now - SESSION_MAX_MS)],
    );
    let closed = 0;
    for (const d of due) {
      const done = await inTx(this.db, async (tx) => {
        const { rows } = await tx.query<PlayRow & { round_id: string }>(
          `SELECT p.round_id, p.user_id, u.display_name AS name, u.glsc_pid AS pid, p.stake, p.payout, p.place,
                  p.created_at AS at
           FROM plays p JOIN users u ON u.id = p.user_id
           WHERE p.user_id = $1 AND p.game = $2 AND p.exported IS NULL AND u.kind = 'profile'
           ORDER BY p.id FOR UPDATE OF p SKIP LOCKED`,
          [d.user_id, d.game],
        );
        if (!rows.length) return false;
        const net = rows.reduce((n, r) => n + Number(r.payout) - Number(r.stake), 0);
        const last = rows.reduce((m, r) => Math.max(m, r.at.getTime()), 0);
        await this.enqueue(
          tx,
          {
            v: 1,
            t: Math.floor(last / 1000),
            game: 'casino',
            mode: d.game,
            players: [{ ...toPlayer(rows[0]!, 1, net), won: net > 0 }],
          },
          rows.map((r) => Number(r.round_id)),
        );
        return true;
      });
      if (done) closed++;
    }
    return closed;
  }

  /** Identifiants déjà présents en fin de fichier (reprise après un arrêt entre l'écriture et sa confirmation). */
  private async tail(): Promise<{ ids: number[]; endsWithNewline: boolean }> {
    let fh;
    try {
      fh = await open(this.file!, 'r');
    } catch {
      return { ids: [], endsWithNewline: true };
    }
    try {
      const { size } = await fh.stat();
      const len = Math.min(size, TAIL_BYTES);
      const buf = Buffer.alloc(len);
      await fh.read(buf, 0, len, size - len);
      const text = buf.toString('utf8');
      const ids: number[] = [];
      for (const m of text.matchAll(/"id":"casino:(\d+)"/g)) ids.push(Number(m[1]));
      return { ids, endsWithNewline: len === 0 || text.endsWith('\n') };
    } finally {
      await fh.close();
    }
  }

  private recovered = false;

  /** Ajoute au fichier les résultats en attente, dans l'ordre. Renvoie le nombre de lignes écrites. */
  async flush(): Promise<number> {
    if (!this.enabled) return 0;
    await mkdir(dirname(this.file!), { recursive: true });
    if (!this.recovered) {
      const { ids, endsWithNewline } = await this.tail();
      if (ids.length)
        await this.db.query(
          'UPDATE results_outbox SET written_at = now() WHERE id = ANY($1::bigint[]) AND written_at IS NULL',
          [ids],
        );
      // Ligne coupée par un arrêt brutal : on la termine (elle est ignorée à la lecture, et réécrite entière).
      if (!endsWithNewline) await appendFile(this.file!, '\n');
      this.recovered = true;
    }
    let written = 0;
    for (;;) {
      const { rows } = await this.db.query<{ id: string; record: GameRecord }>(
        'SELECT id, record FROM results_outbox WHERE written_at IS NULL ORDER BY id LIMIT 500',
      );
      if (!rows.length) return written;
      const lines = rows
        .filter((r) => r.record.players?.length)
        .map(({ id, record }) => `${JSON.stringify({ ...record, id: `casino:${id}` })}\n`);
      if (lines.length) await appendFile(this.file!, lines.join(''));
      await this.db.query(
        'UPDATE results_outbox SET written_at = now() WHERE id = ANY($1::bigint[])',
        [rows.map((r) => r.id)],
      );
      written += lines.length;
    }
  }

  /** RGPD : une fois écrits, les résultats n'ont plus à rester en base (30 jours au plus). */
  async purge(): Promise<number> {
    const { rowCount } = await this.db.query(
      `UPDATE results_outbox SET record = '{}' WHERE written_at < now() - interval '30 days' AND record <> '{}'`,
    );
    return rowCount ?? 0;
  }

  /** Suppression du compte : le joueur disparaît de la boîte d'envoi (ce qui n'est pas encore écrit ne le sera pas). */
  async erase(tx: pg.PoolClient, userId: string): Promise<void> {
    const { rows } = await tx.query<{ id: string; record: GameRecord }>(
      `SELECT o.id, o.record FROM results_outbox o
       WHERE o.id IN (SELECT exported FROM plays WHERE user_id = $1 AND exported IS NOT NULL) FOR UPDATE`,
      [userId],
    );
    const { rows: me } = await tx.query<{ pid: string | null }>(
      'SELECT glsc_pid AS pid FROM users WHERE id = $1',
      [userId],
    );
    const pid = me[0]?.pid;
    for (const r of rows) {
      const players = (r.record.players ?? []).filter((p) => p.pid !== pid);
      await tx.query('UPDATE results_outbox SET record = $2 WHERE id = $1', [
        r.id,
        players.length ? { ...r.record, players } : {},
      ]);
    }
  }
}
