import { z } from 'zod';
import type { Draws } from '../fair';

/**
 * Roulette européenne : 37 cases (0 à 36), un seul zéro. Une mise couvre n numéros et rend 36 / n fois la mise
 * (gain net 36 / n − 1 contre 1) : plein 35:1, cheval 17:1, transversale 11:1, carré 8:1, sixain 5:1, colonne et
 * douzaine 2:1, chances simples 1:1. Retour au joueur : 36 / 37 ≈ 97,30 % pour TOUTES les mises.
 * Le zéro fait perdre les chances simples (pas de « partage » ni de « prison »).
 */

export const POCKETS = 37;
export const RED_NUMBERS: ReadonlySet<number> = new Set([
  1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36,
]);
/** Ordre des cases sur le cylindre (sens horaire depuis le zéro). */
export const WHEEL_ORDER = [
  0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14,
  31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26,
] as const;

export type PocketColor = 'vert' | 'rouge' | 'noir';
export const pocketColor = (n: number): PocketColor =>
  n === 0 ? 'vert' : RED_NUMBERS.has(n) ? 'rouge' : 'noir';

const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const row = (r: number) => [3 * r + 1, 3 * r + 2, 3 * r + 3];

export interface RouletteBetKind {
  key: string;
  numbers: number[];
  label: string;
}

/** Toutes les mises autorisées, générées depuis le tapis. */
function legalBets(): RouletteBetKind[] {
  const out: RouletteBetKind[] = [];
  const add = (numbers: number[], label: string) =>
    out.push({
      key: numbers
        .slice()
        .sort((a, b) => a - b)
        .join('-'),
      numbers,
      label,
    });
  for (let n = 0; n <= 36; n++) add([n], `Plein ${n}`);
  for (let n = 1; n <= 36; n++) {
    if (n % 3 !== 0) add([n, n + 1], `Cheval ${n}-${n + 1}`);
    if (n <= 33) add([n, n + 3], `Cheval ${n}-${n + 3}`);
  }
  for (const n of [1, 2, 3]) add([0, n], `Cheval 0-${n}`);
  for (let r = 0; r < 12; r++) add(row(r), `Transversale ${3 * r + 1}-${3 * r + 3}`);
  add([0, 1, 2], 'Transversale 0-1-2');
  add([0, 2, 3], 'Transversale 0-2-3');
  for (let n = 1; n <= 32; n++)
    if (n % 3 !== 0) add([n, n + 1, n + 3, n + 4], `Carré ${n}-${n + 4}`);
  add([0, 1, 2, 3], 'Carré 0-1-2-3');
  for (let r = 0; r < 11; r++) add([...row(r), ...row(r + 1)], `Sixain ${3 * r + 1}-${3 * r + 6}`);
  for (const c of [1, 2, 3])
    add(
      range(1, 36).filter((n) => (n - c) % 3 === 0),
      `Colonne ${c}`,
    );
  for (const d of [0, 1, 2]) add(range(12 * d + 1, 12 * d + 12), `Douzaine ${d + 1}`);
  add([...RED_NUMBERS], 'Rouge');
  add(
    range(1, 36).filter((n) => !RED_NUMBERS.has(n)),
    'Noir',
  );
  add(
    range(1, 36).filter((n) => n % 2 === 0),
    'Pair',
  );
  add(
    range(1, 36).filter((n) => n % 2 === 1),
    'Impair',
  );
  add(range(1, 18), 'Manque (1-18)');
  add(range(19, 36), 'Passe (19-36)');
  return out;
}

export const ROULETTE_BETS: readonly RouletteBetKind[] = legalBets();
const BY_KEY = new Map(ROULETTE_BETS.map((b) => [b.key, b]));

/** Clé canonique d'une mise (numéros triés), ou null si la combinaison n'existe pas sur le tapis. */
export function rouletteBetKey(numbers: readonly number[]): string | null {
  const key = [...new Set(numbers)].sort((a, b) => a - b).join('-');
  return BY_KEY.has(key) ? key : null;
}
export const rouletteBetByKey = (key: string): RouletteBetKind | undefined => BY_KEY.get(key);

export const ROULETTE_MAX_SPOTS = 40;

export const rouletteBetSchema = z.object({
  bets: z
    .array(
      z.object({
        /** Clé de la mise : numéros couverts, triés, séparés par des tirets (« 0-1-2-3 »). */
        key: z
          .string()
          .max(120)
          .refine((k) => BY_KEY.has(k), 'mise inexistante'),
        amount: z.number().int().positive(),
      }),
    )
    .min(1)
    .max(ROULETTE_MAX_SPOTS),
});
export type RouletteBet = z.infer<typeof rouletteBetSchema>;

/** Regroupe les mises identiques. */
export function normalizeRouletteBet(bet: RouletteBet): RouletteBet {
  const m = new Map<string, number>();
  for (const b of bet.bets) m.set(b.key, (m.get(b.key) ?? 0) + b.amount);
  return { bets: [...m].map(([key, amount]) => ({ key, amount })) };
}

export const rouletteStake = (bet: RouletteBet): number =>
  bet.bets.reduce((s, b) => s + b.amount, 0);

/** Montant rendu (mise comprise) pour une case tirée. */
export function roulettePayout(bet: RouletteBet, pocket: number): number {
  let total = 0;
  for (const b of bet.bets) {
    const kind = BY_KEY.get(b.key)!;
    if (kind.numbers.includes(pocket)) total += (b.amount * 36) / kind.numbers.length;
  }
  return total;
}

export const spinRoulette = (d: Draws): number => d.int(POCKETS);

export interface RouletteOutcome {
  pocket: number;
  color: PocketColor;
}
