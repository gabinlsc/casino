import { z } from 'zod';
import { shuffledShoe, type Card, type Draws } from '../fair';

/**
 * Baccarat (punto banco) : 8 jeux mélangés à chaque coup, règles de tirage officielles (le tableau), aucune
 * décision du joueur. Mises : joueur (1 pour 1), banque (0,95 pour 1 : commission de 5 %), égalité (8 pour 1 ;
 * les mises joueur et banque sont alors rendues), paire joueur et paire banque (11 pour 1 : les deux premières
 * cartes de la main ont le même rang).
 *
 * La mise sur la banque est un multiple de 20 : la commission de 5 % tombe toujours sur un jeton entier.
 * Ordre de distribution : joueur, banque, joueur, banque, puis la 3e carte du joueur, puis celle de la banque.
 */

export const BAC_DECKS = 8;

export const BAC_SPOTS = ['player', 'banker', 'tie', 'player-pair', 'banker-pair'] as const;
export type BacSpot = (typeof BAC_SPOTS)[number];

export const BAC_SPOT_INFO: Record<BacSpot, { name: string; pays: string }> = {
  player: { name: 'Joueur', pays: '1 pour 1' },
  banker: { name: 'Banque', pays: '0,95 pour 1' },
  tie: { name: 'Égalité', pays: '8 pour 1' },
  'player-pair': { name: 'Paire joueur', pays: '11 pour 1' },
  'banker-pair': { name: 'Paire banque', pays: '11 pour 1' },
};

const amount = z.number().int().min(0);
export const bacBetSchema = z
  .object({
    player: amount.default(0),
    banker: amount.refine((n) => n % 20 === 0, 'mise sur la banque : multiple de 20').default(0),
    tie: amount.default(0),
    'player-pair': amount.default(0),
    'banker-pair': amount.default(0),
  })
  .refine((b) => BAC_SPOTS.some((s) => b[s] > 0), 'aucune mise');
export type BacBet = z.infer<typeof bacBetSchema>;

export const bacStake = (b: BacBet): number => BAC_SPOTS.reduce((t, s) => t + b[s], 0);

/** Valeur d'une carte au baccarat : as 1, 2 à 9 leur valeur, 10 et figures 0. */
export function bacValue(c: Card): number {
  const r = c[0]!;
  if (r === 'A') return 1;
  if (r === 'T' || r === 'J' || r === 'Q' || r === 'K') return 0;
  return Number(r);
}

export const bacTotal = (cards: readonly Card[]): number =>
  cards.reduce((t, c) => t + bacValue(c), 0) % 10;

/** La banque tire-t-elle une 3e carte ? `p3` = valeur de la 3e carte du joueur (null s'il n'a pas tiré). */
export function bankerDraws(bankerTotal: number, p3: number | null): boolean {
  if (p3 === null) return bankerTotal <= 5;
  switch (bankerTotal) {
    case 0:
    case 1:
    case 2:
      return true;
    case 3:
      return p3 !== 8;
    case 4:
      return p3 >= 2 && p3 <= 7;
    case 5:
      return p3 >= 4 && p3 <= 7;
    case 6:
      return p3 === 6 || p3 === 7;
    default:
      return false;
  }
}

export type BacWinner = 'player' | 'banker' | 'tie';

export interface BacOutcome {
  player: Card[];
  banker: Card[];
  playerTotal: number;
  bankerTotal: number;
  winner: BacWinner;
  playerPair: boolean;
  bankerPair: boolean;
}

/** Joue un coup à partir des cartes, dans l'ordre du sabot. */
export function bacPlayCards(shoe: readonly Card[]): BacOutcome {
  let i = 0;
  const player = [shoe[i++]!];
  const banker = [shoe[i++]!];
  player.push(shoe[i++]!);
  banker.push(shoe[i++]!);
  const p = bacTotal(player);
  const b = bacTotal(banker);
  // Abattage (8 ou 9) : personne ne tire.
  if (p < 8 && b < 8) {
    let p3: number | null = null;
    if (p <= 5) {
      const c = shoe[i++]!;
      player.push(c);
      p3 = bacValue(c);
    }
    if (bankerDraws(b, p3)) banker.push(shoe[i]!);
  }
  const playerTotal = bacTotal(player);
  const bankerTotal = bacTotal(banker);
  return {
    player,
    banker,
    playerTotal,
    bankerTotal,
    winner: playerTotal > bankerTotal ? 'player' : bankerTotal > playerTotal ? 'banker' : 'tie',
    playerPair: player[0]![0] === player[1]![0],
    bankerPair: banker[0]![0] === banker[1]![0],
  };
}

/** Montant rendu (mises comprises). */
export function bacPayout(bet: BacBet, o: BacOutcome): number {
  let t = 0;
  if (o.winner === 'tie') t += bet.player + bet.banker + bet.tie * 9;
  else if (o.winner === 'player') t += bet.player * 2;
  else t += bet.banker + (bet.banker * 19) / 20;
  if (o.playerPair) t += bet['player-pair'] * 12;
  if (o.bankerPair) t += bet['banker-pair'] * 12;
  return t;
}

export function playBaccarat(bet: BacBet, d: Draws): { outcome: BacOutcome; payout: number } {
  // Six cartes au plus par coup : seules les premières du sabot mélangé servent.
  const outcome = bacPlayCards(shuffledShoe(d, BAC_DECKS));
  return { outcome, payout: bacPayout(bet, outcome) };
}

// ---------- Retour au joueur exact ----------

/**
 * Probabilités exactes (8 jeux, sans remise) : victoire joueur, banque, égalité, en énumérant toutes les suites de
 * valeurs des 4 à 6 cartes utilisées. Et la probabilité d'une paire sur les deux premières cartes d'une main.
 */
export function bacExactOdds(
  // Nombre de cartes de chaque valeur : 0 → 10, V, D, R (16 par jeu), 1 à 9 → 4 par jeu.
  counts: readonly number[] = Array.from({ length: 10 }, (_, v) => (v === 0 ? 16 : 4) * BAC_DECKS),
): {
  player: number;
  banker: number;
  tie: number;
  pair: number;
} {
  const left = [...counts];
  let total = left.reduce((a, b) => a + b, 0);
  const res = { player: 0, banker: 0, tie: 0 };
  // Tire une valeur (en retirant la carte), puis appelle `fn` avec la probabilité de ce tirage.
  const draw = (p: number, fn: (v: number, q: number) => void) => {
    for (let v = 0; v < 10; v++) {
      if (!left[v]) continue;
      const q = (p * left[v]!) / total;
      left[v]!--;
      total--;
      fn(v, q);
      left[v]!++;
      total++;
    }
  };
  const settle = (pt: number, bt: number, q: number) => {
    if (pt > bt) res.player += q;
    else if (bt > pt) res.banker += q;
    else res.tie += q;
  };
  draw(1, (p1, q1) =>
    draw(q1, (b1, q2) =>
      draw(q2, (p2, q3) =>
        draw(q3, (b2, q4) => {
          const p = (p1 + p2) % 10;
          const b = (b1 + b2) % 10;
          if (p >= 8 || b >= 8) return settle(p, b, q4);
          if (p <= 5)
            draw(q4, (p3, q5) => {
              const pt = (p + p3) % 10;
              if (bankerDraws(b, p3)) draw(q5, (b3, q6) => settle(pt, (b + b3) % 10, q6));
              else settle(pt, b, q5);
            });
          else if (bankerDraws(b, null)) draw(q4, (b3, q5) => settle(p, (b + b3) % 10, q5));
          else settle(p, b, q4);
        }),
      ),
    ),
  );
  // Paire : la 2e carte de la main a le même rang que la 1re (ici, parmi 13 rangs, 4 × 8 cartes chacun).
  const n = 52 * BAC_DECKS;
  return { ...res, pair: (4 * BAC_DECKS - 1) / (n - 1) };
}

/** Retour au joueur de chaque mise (fraction de la mise). */
export function bacRtp(): Record<BacSpot, number> {
  const o = bacExactOdds();
  return {
    player: 2 * o.player + o.tie,
    banker: 1.95 * o.banker + o.tie,
    tie: 9 * o.tie,
    'player-pair': 12 * o.pair,
    'banker-pair': 12 * o.pair,
  };
}
