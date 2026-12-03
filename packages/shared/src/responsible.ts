/**
 * Jeu responsable : majorité, pause volontaire, limite de temps de jeu quotidienne et rappel horaire.
 * Les jetons n'ont aucune valeur, mais le temps passé, lui, compte : ces garde-fous s'appliquent comme dans un
 * casino réel, et c'est le SERVEUR qui les fait respecter.
 */

export const JOUEURS_INFO_SERVICE = {
  name: 'Joueurs Info Service',
  phone: '09 74 75 13 13',
  url: 'https://www.joueurs-info-service.fr',
} as const;

/** Pauses volontaires proposées : irrévocables jusqu'à leur terme. */
export const PAUSES = { '24h': 86_400_000, '7d': 7 * 86_400_000 } as const;
export type PauseKind = keyof typeof PAUSES;

/** Limites de temps de jeu quotidiennes proposées, en minutes. */
export const DAILY_LIMITS = [30, 60, 120, 240] as const;
export type DailyLimit = (typeof DAILY_LIMITS)[number];

/** Une limite moins stricte (plus haute, ou supprimée) ne s'applique qu'après ce délai ; plus stricte : tout de suite. */
export const LIMIT_RELAX_DELAY_MS = 86_400_000;

/** Le temps de jeu compte l'intervalle entre deux actions, plafonné : une pause café ne compte pas comme du jeu. */
export const PLAY_GAP_CAP_S = 120;

/** Rappel affiché toutes les heures de jeu. */
export const REMINDER_EVERY_S = 3_600;

export interface LimitState {
  /** Limite en vigueur (minutes), null = aucune. */
  current: number | null;
  /** Limite moins stricte demandée, et date à laquelle elle s'appliquera. */
  pending: number | null | undefined;
  pendingAt: number | null;
}

/** Limite effective à l'instant `now` (une demande en attente arrivée à terme s'applique). */
export function effectiveLimit(s: LimitState, now: number): number | null {
  if (s.pending !== undefined && s.pendingAt !== null && now >= s.pendingAt) return s.pending;
  return s.current;
}

/** Vrai si `next` est plus stricte que `current` (null = aucune limite = la moins stricte). */
export const isStricter = (next: number | null, current: number | null): boolean =>
  next !== null && (current === null || next < current);

/** Nouvel état après une demande de changement de limite. */
export function requestLimit(s: LimitState, next: number | null, now: number): LimitState {
  const cur = effectiveLimit(s, now);
  if (next === cur) return { current: cur, pending: undefined, pendingAt: null };
  if (isStricter(next, cur)) return { current: next, pending: undefined, pendingAt: null };
  return { current: cur, pending: next, pendingAt: now + LIMIT_RELAX_DELAY_MS };
}

/** Temps de jeu du jour après une action à `now` (secondes). Nouveau jour : on repart de zéro. */
export function addPlayTime(
  prev: { day: string; seconds: number; lastAt: number } | null,
  day: string,
  now: number,
): { day: string; seconds: number; lastAt: number } {
  if (!prev || prev.day !== day) return { day, seconds: 0, lastAt: now };
  const gap = Math.max(0, Math.min(PLAY_GAP_CAP_S, Math.floor((now - prev.lastAt) / 1000)));
  return { day, seconds: prev.seconds + gap, lastAt: now };
}

export type PlayBlock = 'adult' | 'paused' | 'limit';

/** Raison pour laquelle le joueur ne peut pas jouer maintenant, ou null. */
export function playBlock(
  s: {
    adult: boolean;
    pauseUntil: number | null;
    limitMinutes: number | null;
    playedTodaySeconds: number;
  },
  now: number,
): PlayBlock | null {
  if (!s.adult) return 'adult';
  if (s.pauseUntil !== null && now < s.pauseUntil) return 'paused';
  if (s.limitMinutes !== null && s.playedTodaySeconds >= s.limitMinutes * 60) return 'limit';
  return null;
}

export const PLAY_BLOCK_MESSAGES: Record<PlayBlock, string> = {
  adult: 'Le casino est réservé aux personnes majeures : confirme que tu as 18 ans ou plus.',
  paused: 'Tu as choisi de faire une pause : le jeu reprendra à la fin de celle-ci.',
  limit: 'Tu as atteint ta limite de temps de jeu pour aujourd’hui. À demain !',
};
