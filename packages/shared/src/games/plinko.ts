import { z } from 'zod';
import type { Draws } from '../fair';

/**
 * Plinko : la bille descend `rows` rangées de clous (8 à 16) ; à chaque clou elle part à gauche ou à droite avec
 * la même probabilité. Elle tombe dans la case k (nombre de rebonds à droite), avec la probabilité C(rows, k) / 2^rows,
 * et la mise est multipliée par le multiplicateur de cette case. Trois niveaux de risque.
 *
 * Multiplicateurs en centièmes (240 = ×2,4), symétriques. Leurs valeurs sont arrondies (entiers au-delà de 30,
 * dixièmes de 2 à 30, centièmes en dessous) : le retour exact de chaque table, entre 98,98 % et 99 %, est calculé
 * par `plinkoRtp` et affiché dans les règles.
 */
export const PLINKO_MIN_ROWS = 8;
export const PLINKO_MAX_ROWS = 16;
export const PLINKO_RISKS = ['low', 'medium', 'high'] as const;
export type PlinkoRisk = (typeof PLINKO_RISKS)[number];

export const PLINKO_RISK_NAMES: Record<PlinkoRisk, string> = {
  low: 'Faible',
  medium: 'Moyen',
  high: 'Élevé',
};

// prettier-ignore
export const PLINKO_TABLES: Record<PlinkoRisk, Record<number, readonly number[]>> = {
  low: {
    8: [560, 240, 139, 80, 52, 80, 139, 240, 560],
    9: [650, 330, 174, 97, 58, 58, 97, 174, 330, 650],
    10: [750, 390, 210, 125, 74, 48, 74, 125, 210, 390, 750],
    11: [850, 460, 250, 150, 90, 59, 59, 90, 150, 250, 460, 850],
    12: [1000, 550, 310, 184, 109, 71, 52, 71, 109, 184, 310, 550, 1000],
    13: [1100, 630, 390, 220, 135, 83, 58, 58, 83, 135, 220, 390, 630, 1100],
    14: [1300, 750, 440, 260, 163, 103, 68, 53, 68, 103, 163, 260, 440, 750, 1300],
    15: [1400, 830, 500, 310, 195, 121, 81, 59, 59, 81, 121, 195, 310, 500, 830, 1400],
    16: [1600, 970, 590, 370, 240, 147, 97, 68, 49, 68, 97, 147, 240, 370, 590, 970, 1600],
  },
  medium: {
    8: [1300, 340, 133, 63, 40, 63, 133, 340, 1300],
    9: [1800, 520, 181, 78, 46, 46, 78, 181, 520, 1800],
    10: [2200, 710, 250, 108, 56, 43, 56, 108, 250, 710, 2200],
    11: [3000, 960, 360, 145, 72, 44, 44, 72, 145, 360, 960, 3000],
    12: [3800, 1270, 470, 198, 97, 55, 38, 55, 97, 198, 470, 1270, 3800],
    13: [4800, 1660, 620, 270, 126, 67, 45, 45, 67, 126, 270, 620, 1660, 4800],
    14: [6400, 2240, 850, 360, 166, 86, 52, 41, 52, 86, 166, 360, 850, 2240, 6400],
    15: [8400, 2980, 1140, 480, 200, 113, 67, 44, 44, 67, 113, 200, 480, 1140, 2980, 8400],
    16: [11000, 3900, 1520, 630, 290, 146, 79, 49, 43, 49, 79, 146, 290, 630, 1520, 3900, 11000],
  },
  high: {
    8: [2900, 490, 112, 36, 20, 36, 112, 490, 2900],
    9: [4500, 780, 174, 54, 24, 24, 54, 174, 780, 4500],
    10: [7000, 1250, 280, 80, 32, 18, 32, 80, 280, 1250, 7000],
    11: [11000, 1950, 430, 122, 44, 23, 23, 44, 122, 430, 1950, 11000],
    12: [17000, 3100, 680, 185, 64, 29, 18, 29, 64, 185, 680, 3100, 17000],
    13: [26000, 4800, 1020, 280, 93, 40, 23, 23, 40, 93, 280, 1020, 4800, 26000],
    14: [42000, 7600, 1640, 460, 135, 53, 24, 19, 24, 53, 135, 460, 1640, 7600, 42000],
    15: [62000, 11600, 2530, 650, 210, 77, 33, 22, 22, 33, 77, 210, 650, 2530, 11600, 62000],
    16: [100000, 18400, 4000, 1000, 290, 106, 46, 27, 22, 27, 46, 106, 290, 1000, 4000, 18400, 100000],
  },
};

export const plinkoBetSchema = z.object({
  amount: z.number().int().min(1),
  rows: z.number().int().min(PLINKO_MIN_ROWS).max(PLINKO_MAX_ROWS),
  risk: z.enum(PLINKO_RISKS),
});
export type PlinkoBet = z.infer<typeof plinkoBetSchema>;

export interface PlinkoOutcome {
  /** Direction à chaque rangée : 0 gauche, 1 droite. */
  path: number[];
  /** Case d'arrivée (0 à rows) = nombre de rebonds à droite. */
  slot: number;
  /** Multiplicateur en centièmes. */
  multiplier: number;
}

/** Gain (mise comprise) arrondi au jeton inférieur. */
export const plinkoPayout = (amount: number, multiplier: number): number =>
  Math.floor((amount * multiplier) / 100);

const binomial = (n: number, k: number): number => {
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return Math.round(r);
};

/** Probabilité exacte de chaque case : C(rows, k) / 2^rows. */
export const plinkoOdds = (rows: number): number[] =>
  Array.from({ length: rows + 1 }, (_, k) => binomial(rows, k) / 2 ** rows);

/** Retour au joueur exact d'une table (avant arrondi du gain). */
export function plinkoRtp(rows: number, risk: PlinkoRisk): number {
  const t = PLINKO_TABLES[risk][rows]!;
  // Somme entière Σ C(rows, k) × multiplicateur, puis une seule division : valeur exacte en double précision.
  const sum = t.reduce((s, m, k) => s + binomial(rows, k) * m, 0);
  return sum / 100 / 2 ** rows;
}

export function playPlinko(bet: PlinkoBet, d: Draws): { outcome: PlinkoOutcome; payout: number } {
  const path = Array.from({ length: bet.rows }, () => d.int(2));
  const slot = path.reduce((a, b) => a + b, 0);
  const multiplier = PLINKO_TABLES[bet.risk][bet.rows]![slot]!;
  return { outcome: { path, slot, multiplier }, payout: plinkoPayout(bet.amount, multiplier) };
}
