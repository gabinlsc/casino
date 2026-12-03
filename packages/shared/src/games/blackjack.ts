import { z } from 'zod';
import { shuffledShoe, type Card, type Draws } from '../fair';

/**
 * Blackjack : 6 jeux mélangés à chaque manche, la banque reste sur tous les 17 (S17) et vérifie le blackjack
 * (carte cachée) quand elle montre un as ou une figure ; blackjack payé 3 pour 2 ; doubler sur les 2 premières
 * cartes, aussi après séparation ; séparer jusqu'à 4 mains (paires de même valeur), as séparés une seule fois avec
 * une seule carte chacun ; assurance (2 pour 1) quand la banque montre un as ; pas d'abandon.
 *
 * Tout le sabot est fixé au début de la manche par le tirage équitable : les cartes sortent dans l'ordre du sabot
 * (joueur, banque visible, joueur, banque cachée, puis à la demande). Les mises sont paires : 3 pour 2 et
 * l'assurance (moitié de la mise) tombent toujours juste.
 */

export const BJ_DECKS = 6;
export const BJ_MAX_HANDS = 4;

export const bjBetSchema = z.object({
  amount: z
    .number()
    .int()
    .min(2)
    .refine((n) => n % 2 === 0, 'mise paire'),
});
export type BjBet = z.infer<typeof bjBetSchema>;

export const bjActionSchema = z.enum(['hit', 'stand', 'double', 'split', 'insure', 'no-insure']);
export type BjAction = z.infer<typeof bjActionSchema>;

export type BjResult = 'blackjack' | 'win' | 'push' | 'lose' | 'bust';

export interface BjHand {
  cards: Card[];
  bet: number;
  doubled: boolean;
  /** Main issue d'une séparation (21 en 2 cartes n'y est pas un blackjack). */
  split: boolean;
  /** As séparés : une seule carte, plus aucune décision. */
  splitAces: boolean;
  done: boolean;
  result?: BjResult;
  payout?: number;
}

export interface BjState {
  shoe: Card[];
  pos: number;
  dealer: Card[];
  hands: BjHand[];
  active: number;
  phase: 'insurance' | 'player' | 'done';
  /** Mise d'assurance (0 = refusée ou non proposée). */
  insurance: number;
  insurancePayout: number;
  /** Nombre d'actions jouées (rejeu des requêtes). */
  steps: number;
}

/** Valeur d'une carte au blackjack (as = 11, compté 1 au besoin). */
export function cardValue(c: Card): number {
  const r = c[0]!;
  if (r === 'A') return 11;
  if (r === 'T' || r === 'J' || r === 'Q' || r === 'K') return 10;
  return Number(r);
}

/** Total d'une main et s'il est « souple » (un as compté 11). */
export function handValue(cards: readonly Card[]): { total: number; soft: boolean } {
  let total = 0;
  let aces = 0;
  for (const c of cards) {
    total += cardValue(c);
    if (c[0] === 'A') aces++;
  }
  while (total > 21 && aces > 0) {
    total -= 10;
    aces--;
  }
  return { total, soft: aces > 0 };
}

export const isBlackjack = (cards: readonly Card[]): boolean =>
  cards.length === 2 && handValue(cards).total === 21;

const draw = (s: BjState): Card => s.shoe[s.pos++]!;

/** Distribue une nouvelle manche. */
export function bjDeal(bet: BjBet, draws: Draws): BjState {
  return bjDealFromShoe(bet, shuffledShoe(draws, BJ_DECKS));
}

export function bjDealFromShoe(bet: BjBet, shoe: Card[]): BjState {
  const s: BjState = {
    shoe,
    pos: 0,
    dealer: [],
    hands: [],
    active: 0,
    phase: 'player',
    insurance: 0,
    insurancePayout: 0,
    steps: 0,
  };
  const p1 = draw(s);
  const d1 = draw(s);
  const p2 = draw(s);
  const d2 = draw(s);
  s.dealer = [d1, d2];
  s.hands = [
    {
      cards: [p1, p2],
      bet: bet.amount,
      doubled: false,
      split: false,
      splitAces: false,
      done: false,
    },
  ];
  if (d1[0] === 'A') s.phase = 'insurance';
  else afterInsurance(s);
  return s;
}

/** Après la décision d'assurance : la banque vérifie son blackjack, puis le joueur joue. */
function afterInsurance(s: BjState): void {
  const up = cardValue(s.dealer[0]!);
  const hand = s.hands[0]!;
  if (up >= 10 && isBlackjack(s.dealer)) {
    hand.done = true;
    finish(s);
    return;
  }
  s.phase = 'player';
  if (isBlackjack(hand.cards)) {
    hand.done = true;
    finish(s);
  }
}

/** Décisions possibles sur la main `active` d'un ensemble de mains (joueur seul ou place d'une table). */
export function bjHandActions(hands: readonly BjHand[], active: number): BjAction[] {
  const h = hands[active]!;
  const acts: BjAction[] = ['hit', 'stand'];
  if (h.cards.length === 2) {
    acts.push('double');
    if (
      cardValue(h.cards[0]!) === cardValue(h.cards[1]!) &&
      hands.length < BJ_MAX_HANDS &&
      !h.splitAces
    )
      acts.push('split');
  }
  return acts;
}

/** Actions possibles maintenant. */
export function bjLegal(s: BjState): BjAction[] {
  if (s.phase === 'done') return [];
  if (s.phase === 'insurance') return ['insure', 'no-insure'];
  return bjHandActions(s.hands, s.active);
}

/** Mise supplémentaire qu'engage une action (doubler, séparer, assurance). */
export function bjExtraStake(s: BjState, action: BjAction): number {
  if (action === 'insure') return s.hands[0]!.bet / 2;
  if (action === 'double' || action === 'split') return s.hands[s.active]!.bet;
  return 0;
}

export class BjIllegal extends Error {}

/** Applique une action du joueur (l'état est modifié sur place). */
export function bjAct(s: BjState, action: BjAction): void {
  if (!bjLegal(s).includes(action)) throw new BjIllegal(`action impossible : ${action}`);
  s.steps++;
  if (s.phase === 'insurance') {
    if (action === 'insure') s.insurance = s.hands[0]!.bet / 2;
    afterInsurance(s);
    return;
  }
  bjHandAct(s.hands, s.active, action, () => draw(s));
  advance(s);
}

/**
 * Joue une décision (tirer, rester, doubler, séparer) sur la main `active` ; `next` sort la carte suivante du sabot.
 * La décision doit être permise (voir bjHandActions).
 */
export function bjHandAct(
  hands: BjHand[],
  active: number,
  action: BjAction,
  next: () => Card,
): void {
  const h = hands[active]!;
  switch (action) {
    case 'hit':
      h.cards.push(next());
      if (handValue(h.cards).total >= 21) h.done = true;
      break;
    case 'stand':
      h.done = true;
      break;
    case 'double':
      h.bet *= 2;
      h.doubled = true;
      h.cards.push(next());
      h.done = true;
      break;
    case 'split': {
      const aces = h.cards[0]![0] === 'A';
      const second: BjHand = {
        cards: [h.cards[1]!],
        bet: h.bet,
        doubled: false,
        split: true,
        splitAces: aces,
        done: false,
      };
      h.cards = [h.cards[0]!];
      h.split = true;
      h.splitAces = aces;
      hands.splice(active + 1, 0, second);
      h.cards.push(next());
      second.cards.push(next());
      for (const x of [h, second]) if (aces || handValue(x.cards).total === 21) x.done = true;
      break;
    }
    default:
      throw new BjIllegal(`action impossible : ${action}`);
  }
}

function advance(s: BjState): void {
  const next = s.hands.findIndex((h) => !h.done);
  if (next >= 0) s.active = next;
  else finish(s);
}

/** La banque joue (si une main est encore en jeu), puis tout est réglé. */
function finish(s: BjState): void {
  s.phase = 'done';
  const dealerBj = isBlackjack(s.dealer);
  const live = s.hands.some((h) => handValue(h.cards).total <= 21);
  const playerBj = s.hands.length === 1 && isBlackjack(s.hands[0]!.cards);
  if (live && !dealerBj && !playerBj) while (handValue(s.dealer).total < 17) s.dealer.push(draw(s));
  for (const h of s.hands) bjSettleHand(h, s.dealer);
  s.insurancePayout = s.insurance > 0 && dealerBj ? s.insurance * 3 : 0;
}

/** Règle une main contre la main finale de la banque (résultat et montant rendu, mise comprise). */
export function bjSettleHand(h: BjHand, dealer: readonly Card[]): void {
  const dealerBj = isBlackjack(dealer);
  const d = handValue(dealer).total;
  const v = handValue(h.cards).total;
  const natural = !h.split && isBlackjack(h.cards);
  let r: BjResult;
  if (v > 21) r = 'bust';
  else if (natural) r = dealerBj ? 'push' : 'blackjack';
  else if (dealerBj) r = 'lose';
  else if (d > 21 || v > d) r = 'win';
  else if (v === d) r = 'push';
  else r = 'lose';
  h.result = r;
  h.payout =
    r === 'blackjack'
      ? h.bet + (h.bet * 3) / 2
      : r === 'win'
        ? h.bet * 2
        : r === 'push'
          ? h.bet
          : 0;
}

/** Total rendu au joueur (mises comprises) une fois la manche finie. */
export function bjPayout(s: BjState): number {
  return s.hands.reduce((t, h) => t + (h.payout ?? 0), 0) + s.insurancePayout;
}

/** Total misé (mise initiale, doubles, séparations, assurance). */
export function bjStaked(s: BjState): number {
  return s.hands.reduce((t, h) => t + h.bet, 0) + s.insurance;
}

/** Reprise d'une manche abandonnée : le joueur refuse l'assurance et reste sur toutes ses mains. */
export function bjAutoFinish(s: BjState): void {
  while (s.phase !== 'done') bjAct(s, s.phase === 'insurance' ? 'no-insure' : 'stand');
}

// ---------- Vue publique (sans le sabot ni la carte cachée tant que la manche dure) ----------

export interface BjView {
  dealer: (Card | null)[];
  dealerTotal: number | null;
  hands: (Omit<BjHand, 'payout' | 'result'> & {
    total: number;
    soft: boolean;
    result: BjResult | null;
    payout: number | null;
  })[];
  active: number;
  phase: BjState['phase'];
  insurance: number;
  insurancePayout: number;
  legal: BjAction[];
  steps: number;
}

export function bjView(s: BjState): BjView {
  const done = s.phase === 'done';
  return {
    dealer: done ? [...s.dealer] : [s.dealer[0]!, null],
    dealerTotal: done ? handValue(s.dealer).total : null,
    hands: s.hands.map((h) => ({
      cards: [...h.cards],
      bet: h.bet,
      doubled: h.doubled,
      split: h.split,
      splitAces: h.splitAces,
      done: h.done,
      ...handValue(h.cards),
      result: h.result ?? null,
      payout: h.payout ?? null,
    })),
    active: s.active,
    phase: s.phase,
    insurance: s.insurance,
    insurancePayout: s.insurancePayout,
    legal: bjLegal(s),
    steps: s.steps,
  };
}

// ---------- Stratégie de base (6 jeux, S17, doubler après séparation, sans abandon) ----------

type Advice = 'H' | 'S' | 'D' | 'Ds' | 'P';

/** Conseil de la stratégie de base pour la main active : l'action qui perd le moins en moyenne. */
export function basicStrategy(
  cards: readonly Card[],
  dealerUp: Card,
  legal: readonly BjAction[],
): BjAction {
  if (legal.includes('insure')) return 'no-insure';
  const up = cardValue(dealerUp);
  const canDouble = legal.includes('double');
  const canSplit = legal.includes('split');
  const resolve = (a: Advice): BjAction =>
    a === 'P'
      ? 'split'
      : a === 'D'
        ? canDouble
          ? 'double'
          : 'hit'
        : a === 'Ds'
          ? canDouble
            ? 'double'
            : 'stand'
          : a === 'H'
            ? 'hit'
            : 'stand';

  if (canSplit && cards.length === 2 && cardValue(cards[0]!) === cardValue(cards[1]!)) {
    const v = cardValue(cards[0]!);
    const pair: Record<number, (u: number) => boolean> = {
      2: (u) => u <= 7,
      3: (u) => u <= 7,
      4: (u) => u === 5 || u === 6,
      6: (u) => u <= 6,
      7: (u) => u <= 7,
      8: () => true,
      9: (u) => u <= 9 && u !== 7,
      11: () => true,
    };
    if (pair[v]?.(up)) return 'split';
  }
  const { total, soft } = handValue(cards);
  if (soft && total <= 20) {
    if (total >= 19) return 'stand';
    if (total === 18) return resolve(up >= 3 && up <= 6 ? 'Ds' : up <= 8 ? 'S' : 'H');
    if (total === 17) return resolve(up >= 3 && up <= 6 ? 'D' : 'H');
    if (total >= 15) return resolve(up >= 4 && up <= 6 ? 'D' : 'H');
    return resolve(up === 5 || up === 6 ? 'D' : 'H');
  }
  if (total >= 17) return 'stand';
  if (total >= 13) return up <= 6 ? 'stand' : 'hit';
  if (total === 12) return up >= 4 && up <= 6 ? 'stand' : 'hit';
  if (total === 11) return resolve(up <= 10 ? 'D' : 'H');
  if (total === 10) return resolve(up <= 9 ? 'D' : 'H');
  if (total === 9) return resolve(up >= 3 && up <= 6 ? 'D' : 'H');
  return 'hit';
}

export const BJ_ACTION_LABELS: Record<BjAction, string> = {
  hit: 'Carte',
  stand: 'Rester',
  double: 'Doubler',
  split: 'Séparer',
  insure: 'Prendre l’assurance',
  'no-insure': 'Pas d’assurance',
};
