/**
 * Le « jour » du casino est celui de Paris : bonus quotidien, renflouement, défis et limite de jeu se remettent à
 * zéro à minuit, heure de Paris (heure d'été comprise).
 */
export const TIME_ZONE = 'Europe/Paris';

const fmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Jour de Paris au format AAAA-MM-JJ. */
export function parisDay(at: Date | number): string {
  return fmt.format(typeof at === 'number' ? new Date(at) : at);
}

/** Nombre de jours entre deux jours AAAA-MM-JJ (b − a). */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

/** Mois de Paris au format AAAA-MM (saisons mensuelles). */
export const parisMonth = (at: Date | number): string => parisDay(at).slice(0, 7);
