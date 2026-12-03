import type { Card } from '../fair';

/**
 * Évaluation des mains de poker (Texas Hold'em) : la meilleure combinaison de 5 cartes parmi 5 à 7.
 *
 * Une main reçoit une valeur entière : plus elle est grande, plus la main est forte ; deux mains de même valeur sont
 * à égalité (partage du pot). La valeur encode la catégorie puis les rangs départageants, du plus important au moins
 * important : catégorie × 13⁵ + r1 × 13⁴ + … + r5 (rangs de 0 = deux à 12 = as).
 */

export const HAND_CATEGORIES = [
  'Carte haute',
  'Paire',
  'Double paire',
  'Brelan',
  'Suite',
  'Couleur',
  'Full',
  'Carré',
  'Quinte flush',
] as const;

const RANK_INDEX: Record<string, number> = {
  '2': 0,
  '3': 1,
  '4': 2,
  '5': 3,
  '6': 4,
  '7': 5,
  '8': 6,
  '9': 7,
  T: 8,
  J: 9,
  Q: 10,
  K: 11,
  A: 12,
};
const RANK_NAMES = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'valet', 'dame', 'roi', 'as'];
const RANK_PLURAL = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'valets', 'dames', 'rois', 'as'];

const encode = (cat: number, ranks: readonly number[]): number => {
  let v = cat;
  for (let i = 0; i < 5; i++) v = v * 13 + (ranks[i] ?? 0);
  return v;
};

/** Plus haute carte d'une suite dans un ensemble de rangs (masque de bits), ou -1. La roue A-2-3-4-5 vaut 3 (le 5). */
function straightHigh(mask: number): number {
  for (let hi = 12; hi >= 4; hi--) {
    const need = 0b11111 << (hi - 4);
    if ((mask & need) === need) return hi;
  }
  // Roue : as, 2, 3, 4, 5.
  const wheel = (1 << 12) | 0b1111;
  return (mask & wheel) === wheel ? 3 : -1;
}

/** Valeur de la meilleure main de 5 cartes parmi `cards` (5 à 7 cartes). */
export function handScore(cards: readonly Card[]): number {
  const counts = new Array<number>(13).fill(0);
  const suitMasks = [0, 0, 0, 0];
  const suitCounts = [0, 0, 0, 0];
  let mask = 0;
  for (const c of cards) {
    const r = RANK_INDEX[c[0]!]!;
    const s = 'cdhs'.indexOf(c[1]!);
    counts[r]!++;
    mask |= 1 << r;
    suitMasks[s]! |= 1 << r;
    suitCounts[s]!++;
  }
  // Quinte flush, couleur.
  const flushSuit = suitCounts.findIndex((n) => n >= 5);
  if (flushSuit >= 0) {
    const sf = straightHigh(suitMasks[flushSuit]!);
    if (sf >= 0) return encode(8, [sf]);
  }
  // Rangs par multiplicité, du plus haut au plus bas.
  const quads: number[] = [];
  const trips: number[] = [];
  const pairs: number[] = [];
  const singles: number[] = [];
  for (let r = 12; r >= 0; r--) {
    const n = counts[r]!;
    if (n === 4) quads.push(r);
    else if (n === 3) trips.push(r);
    else if (n === 2) pairs.push(r);
    else if (n === 1) singles.push(r);
  }
  const highest = (exclude: number[], k: number): number[] => {
    const out: number[] = [];
    for (let r = 12; r >= 0 && out.length < k; r--)
      if (counts[r] && !exclude.includes(r)) out.push(r);
    return out;
  };
  if (quads.length) return encode(7, [quads[0]!, ...highest([quads[0]!], 1)]);
  if (trips.length && (trips.length > 1 || pairs.length)) {
    // Full : le meilleur brelan, puis la meilleure paire (un 2e brelan compte comme paire).
    const t = trips[0]!;
    const p = Math.max(trips[1] ?? -1, pairs[0] ?? -1);
    return encode(6, [t, p]);
  }
  if (flushSuit >= 0) {
    const ranks: number[] = [];
    for (let r = 12; r >= 0 && ranks.length < 5; r--)
      if (suitMasks[flushSuit]! & (1 << r)) ranks.push(r);
    return encode(5, ranks);
  }
  const st = straightHigh(mask);
  if (st >= 0) return encode(4, [st]);
  if (trips.length) return encode(3, [trips[0]!, ...highest([trips[0]!], 2)]);
  if (pairs.length >= 2) {
    const [a, b] = [pairs[0]!, pairs[1]!];
    return encode(2, [a, b, ...highest([a, b], 1)]);
  }
  if (pairs.length) return encode(1, [pairs[0]!, ...highest([pairs[0]!], 3)]);
  return encode(0, highest([], 5));
}

/** Catégorie d'une valeur (0 = carte haute … 8 = quinte flush). */
export const scoreCategory = (score: number): number => Math.floor(score / 13 ** 5);

/** Nom lisible d'une main : « Paire de rois », « Suite au 9 », « Full aux dames par les 4 »… */
export function handName(score: number): string {
  const cat = scoreCategory(score);
  const r = (i: number) => Math.floor(score / 13 ** (4 - i)) % 13;
  switch (cat) {
    case 8:
      return r(0) === 12 ? 'Quinte flush royale' : `Quinte flush au ${RANK_NAMES[r(0)]}`;
    case 7:
      return `Carré de ${RANK_PLURAL[r(0)]}`;
    case 6:
      return `Full aux ${RANK_PLURAL[r(0)]} par les ${RANK_PLURAL[r(1)]}`;
    case 5:
      return `Couleur au ${RANK_NAMES[r(0)]}`;
    case 4:
      return `Suite au ${RANK_NAMES[r(0)]}`;
    case 3:
      return `Brelan de ${RANK_PLURAL[r(0)]}`;
    case 2:
      return `Double paire, ${RANK_PLURAL[r(0)]} et ${RANK_PLURAL[r(1)]}`;
    case 1:
      return `Paire de ${RANK_PLURAL[r(0)]}`;
    default:
      return `Carte haute ${RANK_NAMES[r(0)]}`;
  }
}
