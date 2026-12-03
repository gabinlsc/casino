import { z } from 'zod';
import type { Draws } from '../fair';

/**
 * Crash : un multiplicateur part de ×1,00 et grimpe (exponentiellement, au rythme du serveur) jusqu'à un point de
 * crash tiré d'avance. Le joueur encaisse quand il veut (ou automatiquement à la cible qu'il a fixée) : il gagne
 * mise × multiplicateur si le crash n'est pas encore arrivé, sinon il perd sa mise.
 *
 * Point de crash (en centièmes) : c = ⌊99 / (1 − u)⌋ avec u réel uniforme dans [0, 1) sur 53 bits. Pour toute cible
 * x (en centièmes, ≥ 101), P(c ≥ x) = P(u ≥ 1 − 99/x) = 0,99 / (x/100) : quelle que soit la façon d'encaisser, le
 * retour au joueur est exactement 99 % (avant l'arrondi du gain au jeton inférieur). Environ 1 partie sur 100
 * s'écrase avant ×1,01.
 *
 * Le multiplicateur plafonne à ×1 000 : une partie qui l'atteint est encaissée à ×1 000 (le retour reste 99 %).
 */

/** Multiplicateurs en centièmes. */
export const CRASH_MIN_CASHOUT = 101;
export const CRASH_MAX = 100_000;
/** Croissance : ×2 en 7 s, ×10 en 23 s, ×100 en 46 s, ×1 000 en 70 s. */
export const CRASH_GROWTH_PER_MS = Math.LN2 / 7_000;

export const crashBetSchema = z.object({
  amount: z.number().int().min(1),
  /** Encaissement automatique à ce multiplicateur (centièmes), ou null. */
  auto: z.number().int().min(CRASH_MIN_CASHOUT).max(CRASH_MAX).nullable().default(null),
});
export type CrashBet = z.infer<typeof crashBetSchema>;

/** `cashout: true` : encaisser maintenant ; `false` : attendre la fin (crash ou encaissement automatique). */
export const crashActionSchema = z.object({ cashout: z.boolean() });
export type CrashAction = z.infer<typeof crashActionSchema>;

export interface CrashState {
  amount: number;
  auto: number | null;
  /** Point de crash en centièmes (≥ 99), non plafonné. */
  crash: number;
  /** Heure de départ de la courbe (ms, horloge du serveur). */
  startedAt: number;
  done: boolean;
  /** Multiplicateur encaissé (centièmes), null si perdu ou en cours. */
  cashout: number | null;
}

export interface CrashView {
  amount: number;
  auto: number | null;
  /** Temps écoulé depuis le départ, côté serveur, au moment de la réponse. */
  elapsed: number;
  done: boolean;
  /** Révélés à la fin seulement. */
  crash: number | null;
  cashout: number | null;
}

/** Point de crash (centièmes) à partir d'un réel uniforme dans [0, 1). */
export const crashPointFromUniform = (u: number): number => Math.floor(99 / (1 - u));

export const crashPoint = (d: Draws): number => crashPointFromUniform(d.float());

/** Multiplicateur affiché (centièmes, arrondi à l'inférieur) après `ms` millisecondes. */
export const crashMultiplierAt = (ms: number): number =>
  Math.min(CRASH_MAX, Math.floor(100 * Math.exp(CRASH_GROWTH_PER_MS * Math.max(0, ms))));

/** Instant (ms après le départ) où le multiplicateur atteint `m` centièmes. */
export const crashTimeOf = (m: number): number =>
  Math.max(0, Math.ceil(Math.log(m / 100) / CRASH_GROWTH_PER_MS));

/**
 * Premier multiplicateur où la partie s'arrête d'elle-même : la courbe affiche le point de crash puis s'écrase dès
 * qu'elle le dépasse (crash + 0,01) ; ou l'encaissement automatique ; ou le plafond.
 */
export function crashEnd(s: Pick<CrashState, 'auto' | 'crash'>): number {
  return Math.min(s.crash + 1, s.auto ?? CRASH_MAX, CRASH_MAX);
}

export const crashPayout = (amount: number, cashout: number | null): number =>
  cashout === null ? 0 : Math.floor((amount * cashout) / 100);

export function crashStart(bet: CrashBet, d: Draws, now: number): CrashState {
  return {
    amount: bet.amount,
    auto: bet.auto,
    crash: crashPoint(d),
    startedAt: now,
    done: false,
    cashout: null,
  };
}

/** Fin naturelle : encaissé à la cible (ou au plafond) si le crash ne l'a pas devancée, perdu sinon. */
function finish(s: CrashState): void {
  const target = Math.min(s.auto ?? CRASH_MAX, CRASH_MAX);
  s.cashout = s.crash >= target ? target : null;
  s.done = true;
}

export function crashAct(s: CrashState, a: CrashAction, now: number): void {
  if (s.done) throw new Error('partie terminée');
  const m = crashMultiplierAt(now - s.startedAt);
  if (m >= crashEnd(s)) return finish(s);
  if (!a.cashout) throw new Error('la courbe monte encore');
  if (m < CRASH_MIN_CASHOUT) throw new Error('trop tôt : attends ×1,01');
  // m ≤ crash : le crash n'est pas encore arrivé, l'encaissement est gagnant (même règle que la cible
  // automatique : gagné si crash ≥ multiplicateur encaissé).
  s.cashout = m;
  s.done = true;
}

/** Attente avant d'appliquer l'action « attendre la fin » : jusqu'à la fin connue de la partie. */
export function crashDelay(s: CrashState, a: CrashAction, now: number): number {
  if (a.cashout || s.done) return 0;
  return Math.max(0, s.startedAt + crashTimeOf(crashEnd(s)) - now);
}

/** Partie abandonnée : la courbe est forcément arrivée au bout. */
export const crashAutoFinish = (s: CrashState): void => {
  if (!s.done) finish(s);
};

export function crashView(s: CrashState, now: number): CrashView {
  return {
    amount: s.amount,
    auto: s.auto,
    elapsed: Math.max(0, now - s.startedAt),
    done: s.done,
    crash: s.done ? Math.max(100, Math.min(s.crash, CRASH_MAX)) : null,
    cashout: s.cashout,
  };
}
