import { z } from 'zod';
import { DAILY_LIMITS, PAUSES, type PlayBlock } from './responsible';

/** Contrats de l'API REST, partagés entre le serveur (validation) et le site (typage). */

export const guestSchema = z.object({
  /** Pseudo choisi (facultatif : sinon « Joueur-xxxxxx »). */
  name: z.string().max(40).optional(),
  /** Déclaration de majorité : obligatoire pour entrer. */
  adult: z.literal(true),
});

export const renameSchema = z.object({ name: z.string().max(40) });
export const adultSchema = z.object({ adult: z.literal(true) });
export const pauseSchema = z.object({
  kind: z.enum(Object.keys(PAUSES) as [keyof typeof PAUSES, ...(keyof typeof PAUSES)[]]),
});
export const limitSchema = z.object({
  minutes: z.union([
    z.null(),
    z.literal(DAILY_LIMITS[0]),
    ...DAILY_LIMITS.slice(1).map((m) => z.literal(m)),
  ]),
});
export const deleteAccountSchema = z.object({ confirm: z.string().max(40) });

export interface MeUser {
  id: string;
  name: string;
  kind: 'guest' | 'profile';
  adult: boolean;
  createdAt: string;
}

export interface ResponsibleState {
  /** Fin de la pause en cours (ISO), sinon null. */
  pauseUntil: string | null;
  /** Limite quotidienne en vigueur (minutes), sinon null. */
  limitMinutes: number | null;
  /** Limite moins stricte demandée, qui s'appliquera à `at`. */
  pendingLimit: { minutes: number | null; at: string } | null;
  /** Temps de jeu du jour (heure de Paris), en secondes. */
  playedTodaySeconds: number;
  /** Raison pour laquelle le joueur ne peut pas jouer maintenant, ou null. */
  block: PlayBlock | null;
}

export interface MeResponse {
  user: MeUser | null;
  responsible: ResponsibleState | null;
  /** Profils glsc.fr : null si le service n'est pas configuré. */
  glsc: { profileUrl: string } | null;
  /** Sections ajoutées par les autres modules (portefeuille, équité…). */
  [extra: string]: unknown;
}
