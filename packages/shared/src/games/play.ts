import { z } from 'zod';

/** Parties d'entraînement gratuites par jeu, à vie (comptées par le serveur). */
export const TRAINING_GAMES = 5;

/** Requête de partie : `requestId` (unique, choisi par le client) rend la requête rejouable sans double mise. */
export const playRequestSchema = z.object({
  requestId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
  training: z.boolean().optional(),
  bet: z.unknown(),
});
export type PlayRequest<B> = { requestId: string; training?: boolean; bet: B };

/** Graine et numéro de partie utilisés : de quoi vérifier le tirage une fois la graine révélée. */
export interface FairRef {
  serverHash: string;
  clientSeed: string;
  nonce: number;
}

export interface PlayResponse<O> {
  /** Null pour une partie d'entraînement. */
  roundId: number | null;
  stake: number;
  /** Montant rendu, mise comprise (0 = perdu). */
  payout: number;
  outcome: O;
  /** Solde après la partie (réel, ou fictif pour l'entraînement). */
  balance: number;
  fair: FairRef | null;
  /** Parties d'entraînement restantes (entraînement seulement). */
  trainingLeft?: number;
  /** Rejouée (même requestId) : résultat d'origine, rien n'a été misé de nouveau. */
  replayed?: boolean;
}

/** Solde fictif des parties d'entraînement. */
export const TRAINING_BALANCE = 1_000;

// ---------- Jeux en plusieurs décisions (blackjack, vidéo poker, mines…) ----------

/**
 * Décision dans une manche ouverte. `step` = nombre de décisions déjà jouées : la même décision renvoyée deux fois
 * (réseau) n'est appliquée qu'une fois.
 */
export const actRequestSchema = z.object({
  roundId: z.number().int().positive().nullable(),
  step: z.number().int().min(0).max(1_000),
  action: z.unknown(),
  training: z.boolean().optional(),
});

export interface StepResponse<V> {
  /** Null pour l'entraînement. */
  roundId: number | null;
  /** Total misé jusqu'ici (doubles, séparations… compris). */
  stake: number;
  /** Montant rendu une fois la manche finie (null tant qu'elle dure). */
  payout: number | null;
  done: boolean;
  view: V;
  balance: number;
  fair: FairRef | null;
  trainingLeft?: number;
  replayed?: boolean;
}
