import { z } from 'zod';
import type { Draws } from '../fair';

/**
 * Mines : une grille de 5 × 5 cases cache de 1 à 24 mines, placées avant la mise. Le joueur découvre des cases une
 * à une ; une mine fait tout perdre, sinon il peut encaisser à tout moment après la première case.
 *
 * Après k cases sûres avec m mines, la probabilité d'en être là vaut C(25 − m, k) / C(25, k) ; le multiplicateur
 * est 0,99 × C(25, k) / C(25 − m, k). Chaque point d'encaissement rapporte donc en moyenne 99 % de la mise, et
 * aucune façon de jouer ne fait mieux ni moins bien (avant l'arrondi du gain au jeton inférieur).
 */
export const MINES_TILES = 25;
export const MINES_MIN = 1;
export const MINES_MAX = 24;

export const minesBetSchema = z.object({
  amount: z.number().int().min(1),
  mines: z.number().int().min(MINES_MIN).max(MINES_MAX),
});
export type MinesBet = z.infer<typeof minesBetSchema>;

export const minesActionSchema = z.union([
  z.object({
    reveal: z
      .number()
      .int()
      .min(0)
      .max(MINES_TILES - 1),
  }),
  z.object({ cashout: z.literal(true) }),
]);
export type MinesAction = z.infer<typeof minesActionSchema>;

export interface MinesState {
  amount: number;
  /** Cases piégées (0 à 24, ligne par ligne). */
  layout: number[];
  revealed: number[];
  /** Nombre de décisions jouées (cases + encaissement). */
  actions: number;
  done: boolean;
  /** Case piégée découverte (partie perdue), sinon null. */
  hit: number | null;
}

export interface MinesView {
  amount: number;
  mines: number;
  revealed: number[];
  done: boolean;
  hit: number | null;
  /** Révélées à la fin seulement. */
  layout: number[] | null;
  /** Multiplicateur actuel et après une case sûre de plus (null s'il n'en reste pas). */
  multiplier: number;
  next: number | null;
}

/** Coefficient binomial exact (entier, sans dépassement pour n ≤ 25). */
export function choose(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return Math.round(r);
}

/** Multiplicateur exact après `k` cases sûres avec `m` mines. */
export const minesMultiplier = (m: number, k: number): number =>
  (0.99 * choose(MINES_TILES, k)) / choose(MINES_TILES - m, k);

/** Gain (mise comprise), arrondi au jeton inférieur, en arithmétique entière. */
export const minesPayoutFor = (amount: number, m: number, k: number): number =>
  k === 0
    ? 0
    : Math.floor((amount * 99 * choose(MINES_TILES, k)) / (100 * choose(MINES_TILES - m, k)));

export function minesStart(bet: MinesBet, d: Draws): MinesState {
  const order = d.shuffle(Array.from({ length: MINES_TILES }, (_, i) => i));
  return {
    amount: bet.amount,
    layout: order.slice(0, bet.mines).sort((a, b) => a - b),
    revealed: [],
    actions: 0,
    done: false,
    hit: null,
  };
}

const safeTiles = (s: MinesState) => MINES_TILES - s.layout.length;

export function minesAct(s: MinesState, a: MinesAction): void {
  if (s.done) throw new Error('partie terminée');
  if ('cashout' in a) {
    if (!s.revealed.length) throw new Error('découvre au moins une case');
    s.actions++;
    s.done = true;
    return;
  }
  if (s.revealed.includes(a.reveal)) throw new Error('case déjà découverte');
  s.actions++;
  if (s.layout.includes(a.reveal)) {
    s.hit = a.reveal;
    s.done = true;
    return;
  }
  s.revealed.push(a.reveal);
  // Toutes les cases sûres trouvées : encaissé d'office.
  if (s.revealed.length === safeTiles(s)) s.done = true;
}

export const minesPayout = (s: MinesState): number =>
  s.hit !== null ? 0 : minesPayoutFor(s.amount, s.layout.length, s.revealed.length);

/** Partie abandonnée : encaissée si une case a été découverte, sinon la mise est rendue. */
export function minesAutoFinish(s: MinesState): void {
  if (s.done) return;
  s.done = true;
}

/** Gain d'une partie abandonnée sans aucune case : la mise, rendue. */
export const minesSettle = (s: MinesState): number =>
  s.done && s.hit === null && s.revealed.length === 0 ? s.amount : minesPayout(s);

export function minesView(s: MinesState): MinesView {
  const m = s.layout.length;
  const k = s.revealed.length;
  return {
    amount: s.amount,
    mines: m,
    revealed: s.revealed,
    done: s.done,
    hit: s.hit,
    layout: s.done ? s.layout : null,
    multiplier: k ? minesMultiplier(m, k) : 0,
    next: k < safeTiles(s) ? minesMultiplier(m, k + 1) : null,
  };
}
