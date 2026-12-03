import { z } from 'zod';
import { newDeck, type Card, type Draws } from '../fair';

/**
 * Vidéo poker « Jacks or Better » 9/6 : 5 cartes d'un jeu de 52, le joueur garde celles qu'il veut, les autres
 * sont remplacées une seule fois. Le jeu entier est mélangé à la donne par le tirage équitable : les cartes de
 * remplacement sont les suivantes du paquet (6e, 7e…), dans l'ordre.
 *
 * Retour au joueur avec la stratégie optimale : 99,5439 % (calcul exact sur les 2 598 960 mains et les 32 façons de
 * garder, voir `scripts/video-poker-rtp.ts`).
 */

export const VP_HANDS = [
  { id: 'royal', name: 'Quinte flush royale', pay: 800 },
  { id: 'straight-flush', name: 'Quinte flush', pay: 50 },
  { id: 'four', name: 'Carré', pay: 25 },
  { id: 'full', name: 'Full', pay: 9 },
  { id: 'flush', name: 'Couleur', pay: 6 },
  { id: 'straight', name: 'Quinte', pay: 4 },
  { id: 'three', name: 'Brelan', pay: 3 },
  { id: 'two-pairs', name: 'Deux paires', pay: 2 },
  { id: 'jacks', name: 'Paire de valets ou mieux', pay: 1 },
] as const;
export type VpHandId = (typeof VP_HANDS)[number]['id'];

/** Gains « pour 1 », mise rendue comprise (une paire de valets rend la mise). */
export const VP_PAY: Record<VpHandId, number> = Object.fromEntries(
  VP_HANDS.map((h) => [h.id, h.pay]),
) as Record<VpHandId, number>;

const RANK_INDEX: Record<string, number> = Object.fromEntries(
  ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'].map((r, i) => [r, i]),
);

/** Combinaison d'une main de 5 cartes (null si rien ne paie). Les rangs vont de 0 (deux) à 12 (as). */
export function vpRankIndices(ranks: readonly number[], suits: readonly number[]): VpHandId | null {
  const counts = new Array<number>(13).fill(0);
  for (const r of ranks) counts[r]!++;
  const flush = suits.every((s) => s === suits[0]);
  const distinct = counts.filter((c) => c > 0).length;
  let straight = false;
  let royal = false;
  if (distinct === 5) {
    const sorted = [...ranks].sort((a, b) => a - b);
    if (sorted[4]! - sorted[0]! === 4) straight = true;
    // Quinte blanche : as, 2, 3, 4, 5.
    if (sorted.join() === '0,1,2,3,12') straight = true;
    royal = sorted[0] === 8;
  }
  if (straight && flush) return royal ? 'royal' : 'straight-flush';
  const max = Math.max(...counts);
  if (max === 4) return 'four';
  if (max === 3) return distinct === 2 ? 'full' : 'three';
  if (flush) return 'flush';
  if (straight) return 'straight';
  if (max === 2) {
    if (distinct === 3) return 'two-pairs';
    const pair = counts.findIndex((c) => c === 2);
    return pair >= 9 ? 'jacks' : null; // valet (9), dame, roi, as
  }
  return null;
}

export function vpEvaluate(cards: readonly Card[]): VpHandId | null {
  return vpRankIndices(
    cards.map((c) => RANK_INDEX[c[0]!]!),
    cards.map((c) => 'cdhs'.indexOf(c[1]!)),
  );
}

export const vpBetSchema = z.object({ amount: z.number().int().min(1).max(1_000) });
export type VpBet = z.infer<typeof vpBetSchema>;

/** Décision : les positions (0 à 4) des cartes gardées. */
export const vpActionSchema = z.object({
  hold: z
    .array(z.number().int().min(0).max(4))
    .max(5)
    .refine((a) => new Set(a).size === a.length, 'positions en double'),
});
export type VpAction = z.infer<typeof vpActionSchema>;

export interface VpState {
  deck: Card[];
  bet: number;
  hand: Card[];
  held: number[] | null;
  result: VpHandId | null;
  done: boolean;
}

export function vpDeal(bet: VpBet, draws: Draws): VpState {
  return vpDealFromDeck(bet, draws.shuffle(newDeck()));
}

export function vpDealFromDeck(bet: VpBet, deck: Card[]): VpState {
  return { deck, bet: bet.amount, hand: deck.slice(0, 5), held: null, result: null, done: false };
}

/** Garde les cartes choisies, remplace les autres par les suivantes du paquet. */
export function vpDraw(s: VpState, action: VpAction): void {
  if (s.done) throw new Error('main déjà tirée');
  const held = [...new Set(action.hold)].sort((a, b) => a - b);
  let next = 5;
  s.hand = s.hand.map((c, i) => (held.includes(i) ? c : s.deck[next++]!));
  s.held = held;
  s.result = vpEvaluate(s.hand);
  s.done = true;
}

export const vpPayout = (s: VpState): number => (s.result ? VP_PAY[s.result] * s.bet : 0);

export interface VpView {
  hand: Card[];
  held: number[] | null;
  result: VpHandId | null;
  /** Combinaison déjà en main à la donne (indication). */
  dealt: VpHandId | null;
  done: boolean;
  bet: number;
}

export function vpView(s: VpState): VpView {
  return {
    hand: [...s.hand],
    held: s.held,
    result: s.result,
    dealt: vpEvaluate(s.deck.slice(0, 5)),
    done: s.done,
    bet: s.bet,
  };
}

// ---------- Stratégie optimale : espérance exacte de chacune des 32 façons de garder ----------

/** Gain (pour 1) d'une main donnée en indices 0–51 (rang × 4 + couleur), sans allocation : appelé ~1,7 million de fois. */
const counts = new Int8Array(13);
function fastPay(c: Int32Array): number {
  counts.fill(0);
  let flush = true;
  let mask = 0;
  for (let i = 0; i < 5; i++) {
    const r = c[i]! >> 2;
    counts[r]!++;
    mask |= 1 << r;
    if ((c[i]! & 3) !== (c[0]! & 3)) flush = false;
  }
  let pairs = 0;
  let three = false;
  let four = false;
  let highPair = false;
  for (let r = 0; r < 13; r++) {
    const n = counts[r]!;
    if (n === 4) four = true;
    else if (n === 3) three = true;
    else if (n === 2) {
      pairs++;
      if (r >= 9) highPair = true;
    }
  }
  if (four) return VP_PAY.four;
  if (three) return pairs ? VP_PAY.full : flush ? VP_PAY.flush : VP_PAY.three;
  if (pairs === 2) return flush ? VP_PAY.flush : VP_PAY['two-pairs'];
  if (pairs === 1) return flush ? VP_PAY.flush : highPair ? VP_PAY.jacks : 0;
  // 5 rangs distincts : quinte si les bits se suivent (ou as-2-3-4-5).
  const low = mask & -mask;
  const straight = mask / low === 31 || mask === 0b1000000001111;
  if (straight && flush) return mask === 0b1111100000000 ? VP_PAY.royal : VP_PAY['straight-flush'];
  if (flush) return VP_PAY.flush;
  return straight ? VP_PAY.straight : 0;
}

const CARD_INDEX = new Map(newDeck().map((c, i) => [c, i]));

/**
 * Espérance (en multiples de la mise) de chaque façon de garder, en énumérant tous les tirages possibles parmi les
 * 47 cartes restantes. Renvoie les 32 choix triés du meilleur au moins bon.
 */
export function vpHoldValues(hand: readonly Card[]): { hold: number[]; ev: number }[] {
  const idx = hand.map((c) => CARD_INDEX.get(c)!);
  const rest: number[] = [];
  for (let i = 0; i < 52; i++) if (!idx.includes(i)) rest.push(i);
  const cur = new Int32Array(5);
  const out: { hold: number[]; ev: number }[] = [];
  for (let m = 0; m < 32; m++) {
    const hold = [0, 1, 2, 3, 4].filter((i) => m & (1 << i));
    const k = hold.length;
    hold.forEach((p, j) => (cur[j] = idx[p]!));
    const need = 5 - k;
    let total = 0;
    let n = 0;
    const pick = (from: number, depth: number) => {
      if (depth === need) {
        total += fastPay(cur);
        n++;
        return;
      }
      for (let i = from; i <= rest.length - (need - depth); i++) {
        cur[k + depth] = rest[i]!;
        pick(i + 1, depth + 1);
      }
    };
    pick(0, 0);
    out.push({ hold, ev: total / n });
  }
  return out.sort((a, b) => b.ev - a.ev || b.hold.length - a.hold.length);
}

/** Meilleur choix de cartes à garder (stratégie optimale). */
export const vpBestHold = (hand: readonly Card[]): number[] => vpHoldValues(hand)[0]!.hold;
