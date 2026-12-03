import { z } from 'zod';
import { rouletteBetSchema } from './games/roulette';

/**
 * Tables en direct (partagées entre joueurs) : constantes, messages temps réel et règles du salon de discussion.
 * Le temps réel passe par Socket.IO sur `/ws/socket.io` ; les mises et décisions par l'API HTTP (idempotente, grand
 * livre), le serveur diffuse ensuite le nouvel état.
 */
export const LIVE_SOCKET_PATH = '/ws/socket.io';

// ---------- Salon de discussion ----------

export const CHAT_MAX_LENGTH = 200;
export const CHAT_HISTORY = 30;
/** Un message toutes les 2 s au plus, 12 par minute. */
export const CHAT_MIN_INTERVAL_MS = 2_000;
export const CHAT_PER_MINUTE = 12;
/** Conservation des messages (annoncée dans /confidentialite). */
export const CHAT_RETENTION_DAYS = 30;

export interface ChatMessage {
  id: number;
  name: string;
  text: string;
  at: string;
}

// Mots grossiers les plus courants : masqués par des astérisques (filtre volontairement simple).
const BAD_WORDS = [
  'connard',
  'connasse',
  'salope',
  'encul[ée]?',
  'pute',
  'putain',
  'merde',
  'batard',
  'bâtard',
  'nique',
  'fdp',
  'pd',
  'tg',
  'ntm',
];
const BAD_RE = new RegExp(`(^|[^\\p{L}])(${BAD_WORDS.join('|')})(?=$|[^\\p{L}])`, 'giu');
const LINK_RE = /(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|fr|net|org|io|gg|xyz|me|be|ru|co)\b)/i;

/**
 * Message nettoyé, ou la raison du refus. Pas de lien (ni hameçonnage ni publicité), caractères de contrôle retirés,
 * espaces resserrés, grossièretés masquées.
 */
export function cleanChat(raw: string): { text: string } | { error: string } {
  const text = raw
    // Caractères de contrôle, caractères invisibles et de direction du texte.
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return { error: 'message vide' };
  if ([...text].length > CHAT_MAX_LENGTH) return { error: `${CHAT_MAX_LENGTH} caractères au plus` };
  if (LINK_RE.test(text)) return { error: 'les liens ne sont pas autorisés' };
  return {
    text: text.replace(BAD_RE, (_m, pre: string, w: string) => pre + '*'.repeat([...w].length)),
  };
}

export const chatSendSchema = z.object({
  room: z.string().min(1).max(40),
  text: z.string().max(CHAT_MAX_LENGTH * 4),
});

// ---------- Roulette en direct ----------

export const ROULETTE_LIVE = 'roulette-live';
/** Mises ouvertes 20 s, la bille tourne 9 s, le résultat reste affiché 5 s : un tour toutes les ~34 s. */
export const ROULETTE_LIVE_BET_MS = 20_000;
export const ROULETTE_LIVE_SPIN_MS = 9_000;
export const ROULETTE_LIVE_RESULT_MS = 5_000;

export const liveRouletteBetSchema = z.object({
  requestId: z.string().min(8).max(64),
  round: z.number().int().positive(),
  bet: rouletteBetSchema,
  training: z.boolean().optional(),
});

export type LiveRoulettePhase = 'betting' | 'spinning';

export interface LiveRouletteView {
  table: typeof ROULETTE_LIVE;
  phase: LiveRoulettePhase;
  /** Numéro de manche (= engagement de graine), à reporter sur /verifier. */
  round: number;
  serverHash: string;
  /** Fin de la phase en cours (horodatage serveur, ms) et heure du serveur à l'envoi (pour caler l'horloge). */
  endsAt: number;
  serverNow: number;
  /** Case tirée (phase « spinning » seulement). */
  number: number | null;
  /** Derniers numéros, du plus récent au plus ancien, et la manche précédente (graine révélée). */
  history: number[];
  previous: { round: number; number: number; serverSeed: string } | null;
  /** Mises de la manche, par joueur (pseudo et total). */
  players: { name: string; total: number }[];
}

/** Mises et gains du joueur dans la manche en cours. */
export interface LiveRouletteMine {
  round: number;
  stake: number;
  /** Connu après le tirage. */
  payout: number | null;
  bets: { key: string; amount: number }[];
  training: boolean;
}
