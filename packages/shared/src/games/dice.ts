import { z } from 'zod';
import type { Draws } from '../fair';

/**
 * Dés : un nombre de 0,00 à 99,99 est tiré (10 000 valeurs équiprobables). Le joueur choisit sa chance de gagner,
 * de 1 % à 98 % au centième près, et le sens (« moins de » ou « plus de »). Gain = mise × 99 / chance (en %),
 * arrondi au jeton inférieur : retour de 99 % avant cet arrondi, quelle que soit la chance choisie.
 */

/** Nombre de valeurs possibles du tirage (0,00 à 99,99). */
export const DICE_SIDES = 10_000;
/** Chance en centièmes de pourcent : 1,00 % à 98,00 %. */
export const DICE_MIN_CHANCE = 100;
export const DICE_MAX_CHANCE = 9_800;
/** Retour au joueur, en dix-millièmes (99 %). */
const RTP_BP = 9_900;

export const diceBetSchema = z.object({
  amount: z.number().int().min(1),
  chance: z.number().int().min(DICE_MIN_CHANCE).max(DICE_MAX_CHANCE),
  /** Vrai : gagne si le tirage est AU MOINS 100 − chance ; faux : gagne s'il est sous la chance. */
  over: z.boolean().default(false),
});
export type DiceBet = z.infer<typeof diceBetSchema>;

export interface DiceOutcome {
  /** Tirage en centièmes : 0 à 9 999 (affiché 0,00 à 99,99). */
  roll: number;
  win: boolean;
}

/** Seuil affiché : « moins de X » ou « plus de X » (en centièmes). */
export const diceTarget = (b: Pick<DiceBet, 'chance' | 'over'>): number =>
  b.over ? DICE_SIDES - b.chance : b.chance;

export const diceWins = (b: Pick<DiceBet, 'chance' | 'over'>, roll: number): boolean =>
  b.over ? roll >= DICE_SIDES - b.chance : roll < b.chance;

/** Multiplicateur exact (non arrondi). */
export const diceMultiplier = (chance: number): number => RTP_BP / chance;

/** Gain d'une mise gagnante (mise comprise), arrondi au jeton inférieur, en arithmétique entière. */
export const dicePayout = (amount: number, chance: number): number =>
  Math.floor((amount * RTP_BP) / chance);

export function playDice(bet: DiceBet, d: Draws): { outcome: DiceOutcome; payout: number } {
  const roll = d.int(DICE_SIDES);
  const win = diceWins(bet, roll);
  return { outcome: { roll, win }, payout: win ? dicePayout(bet.amount, bet.chance) : 0 };
}
