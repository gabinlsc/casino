import {
  CHAT_HISTORY,
  CHAT_MIN_INTERVAL_MS,
  CHAT_PER_MINUTE,
  CHAT_RETENTION_DAYS,
  cleanChat,
  type ChatMessage,
} from '@casino/shared';
import type { Db } from '../db/pool';
import { AppError } from '../http-error';
import type { UserService } from '../users/service';

/**
 * Salon des tables en direct. Réservé aux profils glsc.fr (les invités lisent seulement). Messages nettoyés (pas de
 * lien, grossièretés masquées), débit limité par joueur, conservés 30 jours puis purgés.
 */
export class ChatService {
  /** Horodatages des derniers messages de chaque joueur (fenêtre d'une minute). */
  private readonly recent = new Map<string, number[]>();

  constructor(
    private readonly db: Db,
    private readonly users: UserService,
    private readonly rooms: (room: string) => boolean,
  ) {}

  async history(room: string): Promise<ChatMessage[]> {
    const { rows } = await this.db.query<{ id: string; name: string; text: string; at: Date }>(
      `SELECT m.id, u.display_name AS name, m.text, m.created_at AS at
       FROM chat_messages m JOIN users u ON u.id = m.user_id
       WHERE m.room = $1 ORDER BY m.id DESC LIMIT $2`,
      [room, CHAT_HISTORY],
    );
    return rows
      .reverse()
      .map((r) => ({ id: Number(r.id), name: r.name, text: r.text, at: r.at.toISOString() }));
  }

  async send(userId: string, room: string, raw: string, now = Date.now()): Promise<ChatMessage> {
    if (!this.rooms(room)) throw new AppError(404, 'salon inconnu', 'no_room');
    const user = await this.users.get(userId);
    if (!user) throw new AppError(401, 'connexion requise', 'unauthorized');
    if (user.kind !== 'profile')
      throw new AppError(403, 'le salon est réservé aux profils glsc.fr', 'profile_only');
    const cleaned = cleanChat(raw);
    if ('error' in cleaned) throw new AppError(400, cleaned.error, 'bad_message');
    const times = (this.recent.get(userId) ?? []).filter((t) => now - t < 60_000);
    if (times.length && now - times.at(-1)! < CHAT_MIN_INTERVAL_MS)
      throw new AppError(429, 'doucement : un message toutes les 2 secondes', 'rate_limited');
    if (times.length >= CHAT_PER_MINUTE)
      throw new AppError(429, 'trop de messages : patiente une minute', 'rate_limited');
    times.push(now);
    this.recent.set(userId, times);
    const { rows } = await this.db.query<{ id: string; at: Date }>(
      'INSERT INTO chat_messages (room, user_id, text) VALUES ($1, $2, $3) RETURNING id, created_at AS at',
      [room, userId, cleaned.text],
    );
    return {
      id: Number(rows[0]!.id),
      name: user.display_name,
      text: cleaned.text,
      at: rows[0]!.at.toISOString(),
    };
  }

  /** Export RGPD : les messages du joueur. */
  async exportFor(userId: string): Promise<Record<string, unknown>> {
    const { rows } = await this.db.query(
      'SELECT room, text, created_at FROM chat_messages WHERE user_id = $1 ORDER BY id',
      [userId],
    );
    return { chat: rows };
  }

  /** Purge : messages de plus de 30 jours (et mémoire des débits). */
  async purge(): Promise<number> {
    const now = Date.now();
    for (const [k, v] of this.recent) if (!v.some((t) => now - t < 60_000)) this.recent.delete(k);
    const r = await this.db.query(
      `DELETE FROM chat_messages WHERE created_at < now() - make_interval(days => $1)`,
      [CHAT_RETENTION_DAYS],
    );
    return r.rowCount ?? 0;
  }
}
