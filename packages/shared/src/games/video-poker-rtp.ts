import { VP_PAY, vpRankIndices } from './video-poker';

/**
 * Retour au joueur EXACT du vidéo poker avec la stratégie optimale (calcul lourd : quelques secondes ; utilisé par
 * les tests et `scripts/video-poker-rtp.ts`, jamais par le site).
 *
 * Méthode (inclusion-exclusion) : pour chaque sous-ensemble T de 0 à 5 cartes, S(T) = somme des gains de toutes les
 * mains de 5 cartes qui contiennent T. Pour une main H et des cartes gardées h ⊆ H, la somme des gains des mains
 * finales possibles (qui contiennent h et aucune carte jetée) vaut Σ_{h ⊆ T ⊆ H} (−1)^{|T∖h|} S(T) ; divisée par
 * C(47, 5 − |h|), c'est l'espérance de ce choix. Cartes numérotées 0 à 51 : rang × 4 + couleur.
 */

const C: number[][] = Array.from({ length: 53 }, () => new Array<number>(6).fill(0));
for (let n = 0; n <= 52; n++) {
  C[n]![0] = 1;
  for (let k = 1; k <= Math.min(n, 5); k++) C[n]![k] = C[n - 1]![k - 1]! + C[n - 1]![k]!;
}

export type VpSums = Float64Array[];

const payOf = (cards: ArrayLike<number>): number => {
  const ranks: number[] = [];
  const suits: number[] = [];
  for (let i = 0; i < 5; i++) {
    ranks.push(cards[i]! >> 2);
    suits.push(cards[i]! & 3);
  }
  const r = vpRankIndices(ranks, suits);
  return r ? VP_PAY[r] : 0;
};

/** Rang combinatoire (colex) du sous-ensemble `mask` de la main triée `cards`. */
function subsetIndex(cards: ArrayLike<number>, mask: number): [number, number] {
  let k = 0;
  let idx = 0;
  for (let i = 0; i < 5; i++)
    if (mask & (1 << i)) {
      idx += C[cards[i]!]![k + 1]!;
      k++;
    }
  return [k, idx];
}

function forEachHand(fn: (cards: Int32Array) => void): void {
  const cards = new Int32Array(5);
  for (let a = 0; a < 52; a++)
    for (let b = a + 1; b < 52; b++)
      for (let c = b + 1; c < 52; c++)
        for (let d = c + 1; d < 52; d++)
          for (let e = d + 1; e < 52; e++) {
            cards[0] = a;
            cards[1] = b;
            cards[2] = c;
            cards[3] = d;
            cards[4] = e;
            fn(cards);
          }
}

/** S(T) pour tous les sous-ensembles de 0 à 5 cartes. */
export function vpBuildSums(): VpSums {
  const sums = [0, 1, 2, 3, 4, 5].map((k) => new Float64Array(C[52]![k]!));
  forEachHand((cards) => {
    const p = payOf(cards);
    if (p)
      for (let m = 0; m < 32; m++) {
        const [k, idx] = subsetIndex(cards, m);
        sums[k]![idx]! += p;
      }
  });
  return sums;
}

/** Espérance des 32 façons de garder (indice = masque des positions gardées) d'une main triée. */
export function vpHoldEvs(sums: VpSums, cards: ArrayLike<number>): Float64Array {
  const f = new Float64Array(32);
  for (let m = 0; m < 32; m++) {
    const [k, idx] = subsetIndex(cards, m);
    f[m] = sums[k]![idx]!;
  }
  for (let i = 0; i < 5; i++)
    for (let m = 0; m < 32; m++) if (!(m & (1 << i))) f[m] = f[m]! - f[m | (1 << i)]!;
  for (let m = 0; m < 32; m++) {
    let k = 0;
    for (let i = 0; i < 5; i++) if (m & (1 << i)) k++;
    f[m] = f[m]! / C[47]![5 - k]!;
  }
  return f;
}

/** Retour au joueur exact (stratégie optimale) et nombre de mains de chaque combinaison servie. */
export function vpOptimalRtp(sums: VpSums = vpBuildSums()): { rtp: number; hands: number } {
  let total = 0;
  let hands = 0;
  forEachHand((cards) => {
    const evs = vpHoldEvs(sums, cards);
    let best = 0;
    for (let m = 0; m < 32; m++) if (evs[m]! > best) best = evs[m]!;
    total += best;
    hands++;
  });
  return { rtp: total / hands, hands };
}
