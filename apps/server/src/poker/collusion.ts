import { createHmac } from 'node:crypto';
import type { Db } from '../db/pool';

/** Seuils de signalement du « chip dumping » (sur 24 h glissantes, tables d'argent fictif). */
export const DUMP_MIN_AMOUNT = 5_000;
export const DUMP_MIN_HANDS = 3;

/**
 * Empreinte d'une adresse IP : HMAC-SHA256 avec une clé dérivée du secret du serveur, tronqué. L'adresse elle-même
 * n'est jamais stockée ; l'empreinte ne se rapproche d'une adresse qu'avec le secret.
 */
export function ipTag(secret: string, ip: string): string {
  const key = createHmac('sha256', secret).update('poker-ip').digest();
  return createHmac('sha256', key).update(ip).digest('hex').slice(0, 32);
}

/**
 * Cherche les paires « perdant → gagnant » suspectes : sur 24 h, le perdant s'est couché au moins
 * DUMP_MIN_HANDS fois en laissant au total au moins DUMP_MIN_AMOUNT jetons au même adversaire. Chaque paire est
 * signalée au plus une fois par 24 h. Rien n'est bloqué automatiquement : c'est un signal à examiner.
 */
export async function detectChipDumping(
  db: Db,
  min = { amount: DUMP_MIN_AMOUNT, hands: DUMP_MIN_HANDS },
): Promise<{ loser: string; winner: string; amount: number; hands: number }[]> {
  const { rows } = await db.query<{ loser: string; winner: string; amount: string; hands: number }>(
    `WITH pairs AS (
       SELECT l.user_id AS loser, w.user_id AS winner, LEAST(-l.net, w.net) AS amt
       FROM poker_hands h
       JOIN poker_hand_players l ON l.hand_id = h.id AND l.net < 0
       JOIN poker_hand_players w ON w.hand_id = h.id AND w.net > 0
       WHERE h.game = 'poker-cash' AND h.created_at > now() - interval '24 hours'
         AND EXISTS (SELECT 1 FROM jsonb_array_elements(h.data->'actions') a
                     WHERE (a->>'seat')::int = l.seat AND a->>'action' = 'passe')
     ), sums AS (
       SELECT loser, winner, sum(amt) AS amount, count(*)::int AS hands FROM pairs GROUP BY loser, winner
     )
     INSERT INTO poker_flags (loser_id, winner_id, amount, hands, reason)
     SELECT loser, winner, amount, hands, 'pertes répétées en se couchant face au même joueur (24 h)'
     FROM sums s
     WHERE amount >= $1 AND hands >= $2
       AND NOT EXISTS (SELECT 1 FROM poker_flags f WHERE f.loser_id = s.loser AND f.winner_id = s.winner
                       AND f.created_at > now() - interval '24 hours')
     RETURNING loser_id AS loser, winner_id AS winner, amount, hands`,
    [min.amount, min.hands],
  );
  return rows.map((r) => ({ ...r, amount: Number(r.amount) }));
}
