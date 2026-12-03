import { z } from 'zod';
import type { Draws } from '../fair';

/**
 * Roue : une case tirée au hasard parmi toutes (équiprobables), qui donne un multiplicateur de la mise. Trois
 * niveaux de risque, chacun avec sa roue ; la moyenne des multiplicateurs vaut exactement 0,99 sur chaque roue
 * (retour au joueur de 99 %, avant l'arrondi du gain au jeton inférieur).
 *
 * Multiplicateurs en dixièmes (12 = ×1,2), dans l'ordre des cases sur la roue.
 */
export const WHEEL_RISKS = ['low', 'medium', 'high'] as const;
export type WheelRisk = (typeof WHEEL_RISKS)[number];

export const WHEEL_RISK_NAMES: Record<WheelRisk, string> = {
  low: 'Faible',
  medium: 'Moyen',
  high: 'Élevé',
};

// prettier-ignore
export const WHEELS: Record<WheelRisk, readonly number[]> = {
  // 10 cases : 2 × 0, 7 × 1,2, 1 × 1,5 → somme 9,9.
  low: [12, 12, 0, 12, 15, 12, 12, 0, 12, 12],
  // 20 cases : 10 × 0, 6 × 1,5, 3 × 2, 1 × 4,8 → somme 19,8.
  medium: [0, 15, 0, 20, 0, 15, 0, 15, 0, 20, 0, 48, 0, 15, 0, 20, 0, 15, 0, 15],
  // 30 cases : 29 × 0, 1 × 29,7 → somme 29,7.
  high: [297, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
};

export const wheelBetSchema = z.object({
  amount: z.number().int().min(1),
  risk: z.enum(WHEEL_RISKS),
});
export type WheelBet = z.infer<typeof wheelBetSchema>;

export interface WheelOutcome {
  /** Case tirée (indice dans `WHEELS[risk]`). */
  index: number;
  /** Multiplicateur en dixièmes. */
  multiplier: number;
}

/** Gain (mise comprise) pour un multiplicateur en dixièmes, arrondi au jeton inférieur. */
export const wheelPayout = (amount: number, multiplier: number): number =>
  Math.floor((amount * multiplier) / 10);

/** Retour au joueur exact de la roue (avant arrondi). */
export const wheelRtp = (risk: WheelRisk): number =>
  WHEELS[risk].reduce((a, b) => a + b, 0) / 10 / WHEELS[risk].length;

export function playWheel(bet: WheelBet, d: Draws): { outcome: WheelOutcome; payout: number } {
  const wheel = WHEELS[bet.risk];
  const index = d.int(wheel.length);
  const multiplier = wheel[index]!;
  return { outcome: { index, multiplier }, payout: wheelPayout(bet.amount, multiplier) };
}
