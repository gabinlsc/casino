import { z } from 'zod';
import type { Card } from '../fair';
import {
  BjIllegal,
  bjHandAct,
  bjHandActions,
  bjSettleHand,
  cardValue,
  handValue,
  isBlackjack,
  type BjAction,
  type BjHand,
  type BjResult,
} from './blackjack';

/**
 * Blackjack en direct : jusqu'à 5 joueurs face à la même banque, un sabot de 6 jeux mélangé à chaque manche par le
 * tirage équitable de la table. Mêmes règles que le blackjack seul (banque reste sur 17 souple, 3 pour 2, doubler
 * sur 2 cartes y compris après séparation, jusqu'à 4 mains, as séparés une carte), SANS assurance.
 *
 * Distribution dans l'ordre du sabot : une carte à chaque place (de la 1re à la 5e), la carte visible de la banque,
 * une 2e carte à chaque place, la carte cachée. Si la banque montre un as ou une figure, elle vérifie son blackjack :
 * s'il y est, la manche s'arrête (les blackjacks des joueurs sont rendus, le reste est perdu). Les places jouent
 * ensuite chacune leur tour, puis la banque tire jusqu'à 17 si une main peut encore gagner.
 */

export const BLACKJACK_LIVE = 'blackjack-live';
export const BJL_SEATS = 5;
/** Mises 15 s ; 15 s par décision (sinon la main reste) ; résultat affiché 6 s. */
export const BJL_BET_MS = 15_000;
export const BJL_TURN_MS = 15_000;
export const BJL_RESULT_MS = 6_000;

export const BJL_ACTIONS = ['hit', 'stand', 'double', 'split'] as const;

export const liveBjSitSchema = z.object({
  requestId: z.string().min(8).max(64),
  round: z.number().int().positive(),
  seat: z
    .number()
    .int()
    .min(0)
    .max(BJL_SEATS - 1),
  amount: z
    .number()
    .int()
    .min(2)
    .refine((n) => n % 2 === 0, 'mise paire'),
  training: z.boolean().optional(),
});

export const liveBjActSchema = z.object({
  round: z.number().int().positive(),
  seat: z
    .number()
    .int()
    .min(0)
    .max(BJL_SEATS - 1),
  /** Nombre de décisions déjà jouées à cette place : une décision renvoyée deux fois n'est jouée qu'une fois. */
  step: z.number().int().min(0),
  action: z.enum(BJL_ACTIONS),
});

export interface BjlSeat {
  name: string;
  training: boolean;
  hands: BjHand[];
  active: number;
  done: boolean;
  steps: number;
}

export interface BjlRound {
  shoe: Card[];
  pos: number;
  dealer: Card[];
  seats: (BjlSeat | null)[];
  /** Place qui doit jouer (null : personne, la manche est finie). */
  turn: number | null;
  phase: 'playing' | 'done';
}

const draw = (r: BjlRound): Card => r.shoe[r.pos++]!;

/** Distribue une manche aux places occupées (`bets[i]` : nom et mise de la place i, ou null). */
export function bjlDeal(
  bets: readonly ({ name: string; amount: number; training: boolean } | null)[],
  shoe: Card[],
): BjlRound {
  const seats: (BjlSeat | null)[] = Array.from({ length: BJL_SEATS }, (_, i) => {
    const b = bets[i];
    return b
      ? {
          name: b.name,
          training: b.training,
          active: 0,
          done: false,
          steps: 0,
          hands: [
            {
              cards: [],
              bet: b.amount,
              doubled: false,
              split: false,
              splitAces: false,
              done: false,
            },
          ],
        }
      : null;
  });
  if (!seats.some(Boolean)) throw new Error('aucune place occupée');
  const r: BjlRound = { shoe, pos: 0, dealer: [], seats, turn: null, phase: 'playing' };
  const occupied = seats.filter((s): s is BjlSeat => !!s);
  for (const s of occupied) s.hands[0]!.cards.push(draw(r));
  r.dealer.push(draw(r));
  for (const s of occupied) s.hands[0]!.cards.push(draw(r));
  r.dealer.push(draw(r));

  if (cardValue(r.dealer[0]!) >= 10 && isBlackjack(r.dealer)) {
    for (const s of occupied) seatDone(s);
    finish(r);
    return r;
  }
  for (const s of occupied) if (isBlackjack(s.hands[0]!.cards)) seatDone(s);
  nextTurn(r);
  return r;
}

function seatDone(s: BjlSeat): void {
  for (const h of s.hands) h.done = true;
  s.done = true;
}

function nextTurn(r: BjlRound): void {
  const i = r.seats.findIndex((s) => s && !s.done);
  if (i < 0) finish(r);
  else {
    r.turn = i;
    const s = r.seats[i]!;
    s.active = s.hands.findIndex((h) => !h.done);
  }
}

/** Décisions possibles pour la place `seat` (vide si ce n'est pas son tour). */
export function bjlLegal(r: BjlRound, seat: number): BjAction[] {
  if (r.phase !== 'playing' || r.turn !== seat) return [];
  const s = r.seats[seat]!;
  return bjHandActions(s.hands, s.active);
}

/** Joue une décision de la place `seat` (l'état est modifié sur place). */
export function bjlAct(r: BjlRound, seat: number, action: BjAction): void {
  if (!bjlLegal(r, seat).includes(action)) throw new BjIllegal(`action impossible : ${action}`);
  const s = r.seats[seat]!;
  s.steps++;
  bjHandAct(s.hands, s.active, action, () => draw(r));
  const next = s.hands.findIndex((h) => !h.done);
  if (next >= 0) s.active = next;
  else {
    s.done = true;
    nextTurn(r);
  }
}

/** Mise supplémentaire qu'engage une décision (doubler, séparer). */
export function bjlExtraStake(r: BjlRound, seat: number, action: BjAction): number {
  const s = r.seats[seat]!;
  return action === 'double' || action === 'split' ? s.hands[s.active]!.bet : 0;
}

/** La banque joue si une main peut encore gagner contre elle, puis toutes les mains sont réglées. */
function finish(r: BjlRound): void {
  r.phase = 'done';
  r.turn = null;
  const hands = r.seats.flatMap((s) => s?.hands ?? []);
  const dealerBj = isBlackjack(r.dealer);
  // Une main encore en jeu qui n'est pas un blackjack d'origine (déjà payé quoi que fasse la banque).
  const contested = hands.some(
    (h) => handValue(h.cards).total <= 21 && (h.split || !isBlackjack(h.cards)),
  );
  if (contested && !dealerBj) while (handValue(r.dealer).total < 17) r.dealer.push(draw(r));
  for (const h of hands) bjSettleHand(h, r.dealer);
}

export const bjlPayout = (s: BjlSeat): number => s.hands.reduce((t, h) => t + (h.payout ?? 0), 0);
export const bjlStaked = (s: BjlSeat): number => s.hands.reduce((t, h) => t + h.bet, 0);

// ---------- Vue publique ----------

export type LiveBjPhase = 'betting' | 'playing' | 'done';

export interface LiveBjHandView {
  cards: Card[];
  bet: number;
  total: number;
  soft: boolean;
  doubled: boolean;
  split: boolean;
  done: boolean;
  result: BjResult | null;
  payout: number | null;
}

export interface LiveBjSeatView {
  name: string;
  training: boolean;
  /** Mise posée (phase de mises) ; les mains une fois la donne faite. */
  bet: number;
  hands: LiveBjHandView[];
  active: number;
  done: boolean;
  steps: number;
}

export interface LiveBlackjackView {
  table: typeof BLACKJACK_LIVE;
  phase: LiveBjPhase;
  round: number;
  serverHash: string;
  endsAt: number;
  serverNow: number;
  seats: (LiveBjSeatView | null)[];
  turn: number | null;
  /** Décisions possibles pour la place dont c'est le tour. */
  legal: BjAction[];
  /** Carte cachée (null) jusqu'à la fin de la manche. */
  dealer: (Card | null)[];
  dealerTotal: number | null;
  previous: { round: number; serverSeed: string } | null;
}

/** Ma place dans la manche en cours. */
export interface LiveBjMine {
  round: number;
  seat: number;
  training: boolean;
}

export function bjlSeatView(s: BjlSeat): LiveBjSeatView {
  return {
    name: s.name,
    training: s.training,
    bet: s.hands.reduce((t, h) => t + h.bet, 0),
    hands: s.hands.map((h) => ({
      cards: [...h.cards],
      bet: h.bet,
      ...handValue(h.cards),
      doubled: h.doubled,
      split: h.split,
      done: h.done,
      result: h.result ?? null,
      payout: h.payout ?? null,
    })),
    active: s.active,
    done: s.done,
    steps: s.steps,
  };
}

/** Partie publique de la donne : ni le sabot ni la carte cachée tant que la manche dure. */
export function bjlRoundView(
  r: BjlRound,
): Pick<LiveBlackjackView, 'seats' | 'turn' | 'legal' | 'dealer' | 'dealerTotal'> {
  const done = r.phase === 'done';
  return {
    seats: r.seats.map((s) => (s ? bjlSeatView(s) : null)),
    turn: r.turn,
    legal: r.turn === null ? [] : bjlLegal(r, r.turn),
    dealer: done ? [...r.dealer] : [r.dealer[0]!, null],
    dealerTotal: done ? handValue(r.dealer).total : null,
  };
}
