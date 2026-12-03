/**
 * Barème « équilibré » des jetons. Tous les montants sont des ENTIERS (jetons), jamais des flottants.
 * Les jetons sont 100 % virtuels : ils ne s'achètent pas, ne se retirent pas, ne s'échangent pas et n'ont aucune
 * valeur. Ce barème est la seule source de jetons « créés » (tracée dans le grand livre par le compte bonus).
 */

/** Dotation à la création du compte (et à chaque nouvelle saison mensuelle). */
export const STARTING_CHIPS = 5_000;

/** Bonus quotidien : 1 000 le premier jour, +100 par jour consécutif, plafonné à +700 (7 jours de série). */
export const DAILY_BASE = 1_000;
export const DAILY_STREAK_STEP = 100;
export const DAILY_STREAK_CAP = 7;

/** Renflouement : une fois par jour, si le solde passe sous 100, il remonte à 2 000. */
export const REFILL_BELOW = 100;
export const REFILL_TO = 2_000;

/** Plus grand montant manipulé : bien en deçà de Number.MAX_SAFE_INTEGER (aucune perte de précision possible). */
export const MAX_CHIPS = 1_000_000_000_000;

/** Série du jour : +1 si le dernier bonus date d'hier, sinon on repart à 1. */
export function nextStreak(
  last: { day: string; streak: number } | null,
  yesterday: string,
): number {
  return last && last.day === yesterday ? last.streak + 1 : 1;
}

/** Montant du bonus quotidien pour une série de `streak` jours (1 = premier jour). */
export function dailyBonus(streak: number): number {
  const s = Math.max(1, Math.floor(streak));
  return DAILY_BASE + DAILY_STREAK_STEP * Math.min(s - 1, DAILY_STREAK_CAP);
}

/** Montant du renflouement pour ce solde (0 si non éligible). */
export function refillAmount(balance: number): number {
  return balance < REFILL_BELOW ? REFILL_TO - balance : 0;
}

/** Vrai pour un montant de jetons valide : entier, positif ou nul, borné. */
export const isChipAmount = (n: unknown): n is number =>
  typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 && n <= MAX_CHIPS;

/** « 12 345 » : espaces fines insécables, à la française. */
export function formatChips(n: number): string {
  return new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(n);
}
