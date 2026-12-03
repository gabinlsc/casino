import type { Card } from '../fair';
import { handScore, scoreCategory } from './evaluate';
import { pkLegal, pkPot, type PkAction, type PkHand } from './holdem';

const RANKS = '23456789TJQKA';
const rank = (c: Card): number => RANKS.indexOf(c[0]!);

/**
 * Force estimée d'une main (0 à 1), grossière mais rapide : avant le flop d'après les deux cartes, ensuite d'après la
 * catégorie de la meilleure main. Sert uniquement aux adversaires de l'entraînement (aucun jeton en jeu).
 */
export function pkBotStrength(hole: readonly Card[], board: readonly Card[]): number {
  const [a, b] = [rank(hole[0]!), rank(hole[1]!)].sort((x, y) => y - x) as [number, number];
  if (board.length === 0) {
    if (a === b) return 0.5 + a / 26;
    let s = (a + b) / 30;
    if (hole[0]![1] === hole[1]![1]) s += 0.06;
    if (a - b === 1) s += 0.04;
    if (a >= 10) s += 0.05;
    return Math.min(0.9, s);
  }
  const cat = scoreCategory(handScore([...hole, ...board]));
  const boardCat = board.length >= 5 ? scoreCategory(handScore(board)) : -1;
  // La main est-elle sur le tableau seulement ? Alors elle ne vaut guère mieux qu'une carte haute.
  if (cat === boardCat) return 0.2;
  return [0.15 + a / 60, 0.45, 0.65, 0.78, 0.84, 0.88, 0.93, 0.97, 0.99, 1][cat]!;
}

/** Décision d'un adversaire d'entraînement. `rand` : nombre au hasard dans [0, 1[. */
export function pkBotAction(h: PkHand, seat: number, rand: () => number = Math.random): PkAction {
  const legal = pkLegal(h);
  const p = h.seats[seat]!;
  const s = pkBotStrength(p.hole, h.board);
  const pot = pkPot(h);
  const r = rand();
  const raiseTo = (frac: number): PkAction | null => {
    if (!legal.raise) return null;
    const to = Math.round(h.currentBet + pot * frac);
    return { type: 'raise', to: Math.min(legal.raise.max, Math.max(legal.raise.min, to)) };
  };
  if (s > 0.8 && r < 0.6)
    return raiseTo(0.75) ?? (legal.check ? { type: 'check' } : { type: 'call' });
  if (legal.check) {
    if ((s > 0.55 && r < 0.5) || r < 0.08) return raiseTo(0.5) ?? { type: 'check' };
    return { type: 'check' };
  }
  const odds = legal.call / (pot + legal.call);
  if (s >= odds + 0.12 || (legal.call <= h.blinds.big && r < 0.4) || r < 0.06)
    return { type: 'call' };
  return { type: 'fold' };
}
