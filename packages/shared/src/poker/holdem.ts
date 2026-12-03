import { z } from 'zod';
import type { Card } from '../fair';
import { handName, handScore } from './evaluate';

/**
 * Une main de Texas Hold'em sans limite (2 à 6 joueurs), sans commission.
 *
 * Donne, dans l'ordre du paquet mélangé (aucune carte brûlée) : une carte à chaque joueur en commençant par la petite
 * blind, puis une 2e carte dans le même ordre, puis le flop (3 cartes), le tournant et la rivière.
 *
 * Blinds : la petite blind est à gauche du bouton, la grosse à sa gauche ; à deux joueurs, le bouton paie la petite
 * blind, parle en premier avant le flop et en dernier ensuite. Un joueur qui n'a pas de quoi payer sa blind est à
 * tapis pour ce qu'il a ; les autres doivent tout de même suivre la grosse blind entière.
 *
 * Relances : au moins la taille de la dernière relance complète (au minimum la grosse blind). Un tapis inférieur à
 * une relance complète ne rouvre pas les relances pour ceux qui avaient déjà parlé (ils peuvent suivre ou passer).
 *
 * Pots : un pot principal et des pots annexes par niveau de mise ; une mise que personne n'a suivie revient à son
 * auteur. À égalité, le pot est partagé ; les jetons indivisibles vont aux gagnants dans l'ordre à partir de la
 * gauche du bouton.
 */

export const PK_MAX_SEATS = 6;

export type PkStreet = 'preflop' | 'flop' | 'turn' | 'river' | 'done';

export const pkActionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('fold') }),
  z.object({ type: z.literal('check') }),
  z.object({ type: z.literal('call') }),
  /** Miser ou relancer jusqu'à `to` jetons au total devant soi sur ce tour d'enchères. */
  z.object({ type: z.literal('raise'), to: z.number().int().positive() }),
]);
export type PkAction = z.infer<typeof pkActionSchema>;

export interface PkPlayer {
  /** Identifiant opaque du joueur (côté serveur). */
  id: string;
  name: string;
  stack: number;
  hole: Card[];
  /** Mise devant soi sur ce tour d'enchères ; total mis dans la main. */
  bet: number;
  total: number;
  folded: boolean;
  allIn: boolean;
  /** A parlé depuis la dernière relance (complète ou non). */
  acted: boolean;
  /** Peut encore relancer (faux après un tapis incomplet, s'il avait déjà parlé). */
  canRaise: boolean;
}

export interface PkPotResult {
  amount: number;
  /** Places gagnantes et montant reçu par chacune. */
  winners: { seat: number; amount: number }[];
}

export interface PkHand {
  deck: Card[];
  pos: number;
  seats: (PkPlayer | null)[];
  button: number;
  sbSeat: number;
  bbSeat: number;
  blinds: { small: number; big: number };
  street: PkStreet;
  board: Card[];
  toAct: number | null;
  currentBet: number;
  minRaise: number;
  /** Décisions jouées (rejeu des requêtes). */
  steps: number;
  /** Fin de main : pots, mains montrées (abattage), gains par place. */
  pots: PkPotResult[];
  showdown: boolean;
  won: number[];
  log: { seat: number; street: PkStreet; action: string; amount: number }[];
}

export class PkIllegal extends Error {}

const draw = (h: PkHand): Card => h.deck[h.pos++]!;

/** Places occupées dans l'ordre de jeu à partir de la place qui suit `from` (exclue), en faisant le tour. */
function order(seats: readonly (PkPlayer | null)[], from: number): number[] {
  const n = seats.length;
  const out: number[] = [];
  for (let k = 1; k <= n; k++) {
    const i = (from + k) % n;
    if (seats[i]) out.push(i);
  }
  return out;
}

/** Bouton suivant : la prochaine place occupée après `prev` (ou la première si prev est -1). */
export function pkNextButton(occupied: readonly boolean[], prev: number): number {
  const n = occupied.length;
  for (let k = 1; k <= n; k++) {
    const i = (prev + k + n) % n;
    if (occupied[i]) return i;
  }
  throw new Error('aucune place occupée');
}

/**
 * Nouvelle main. `players[i]` : joueur assis à la place i (avec un tapis > 0), ou null. Il faut au moins 2 joueurs.
 */
export function pkDeal(
  players: readonly ({ id: string; name: string; stack: number } | null)[],
  button: number,
  blinds: { small: number; big: number },
  deck: Card[],
): PkHand {
  const seats: (PkPlayer | null)[] = players.map((p) =>
    p && p.stack > 0
      ? {
          id: p.id,
          name: p.name,
          stack: p.stack,
          hole: [],
          bet: 0,
          total: 0,
          folded: false,
          allIn: false,
          acted: false,
          canRaise: true,
        }
      : null,
  );
  const live = seats.filter(Boolean).length;
  if (live < 2) throw new Error('il faut au moins 2 joueurs');
  if (!seats[button]) throw new Error('bouton sur une place vide');
  const after = order(seats, button);
  const headsUp = live === 2;
  const sbSeat = headsUp ? button : after[0]!;
  const bbSeat = headsUp ? after[0]! : after[1]!;
  const h: PkHand = {
    deck,
    pos: 0,
    seats,
    button,
    sbSeat,
    bbSeat,
    blinds,
    street: 'preflop',
    board: [],
    toAct: null,
    currentBet: blinds.big,
    minRaise: blinds.big,
    steps: 0,
    pots: [],
    showdown: false,
    won: seats.map(() => 0),
    log: [],
  };
  post(h, sbSeat, blinds.small, 'petite blind');
  post(h, bbSeat, blinds.big, 'grosse blind');
  // Cartes : à partir de la petite blind, une carte chacun, deux fois.
  const dealOrder = [sbSeat, ...order(seats, sbSeat).filter((i) => i !== sbSeat)];
  for (let round = 0; round < 2; round++) for (const i of dealOrder) seats[i]!.hole.push(draw(h));
  // Premier à parler : à gauche de la grosse blind (à deux : le bouton / petite blind).
  h.toAct = firstToAct(h, bbSeat);
  if (h.toAct === null) advanceStreet(h);
  return h;
}

function post(h: PkHand, seat: number, amount: number, label: string): void {
  const p = h.seats[seat]!;
  const a = Math.min(amount, p.stack);
  p.stack -= a;
  p.bet += a;
  p.total += a;
  if (p.stack === 0) p.allIn = true;
  h.log.push({ seat, street: h.street, action: label, amount: a });
}

/** Prochain joueur qui doit parler après `from`, ou null si le tour d'enchères est clos. */
function firstToAct(h: PkHand, from: number): number | null {
  const contenders = h.seats.filter((p) => p && !p.folded);
  if (contenders.length <= 1) return null;
  const canAct = contenders.filter((p) => !p!.allIn);
  // Personne ne peut plus miser (ou un seul joueur face à des tapis, déjà à hauteur) : plus d'enchères.
  if (canAct.length === 0) return null;
  if (canAct.length === 1 && canAct[0]!.bet >= h.currentBet) return null;
  for (const i of order(h.seats, from)) {
    const p = h.seats[i]!;
    if (p.folded || p.allIn) continue;
    if (!p.acted || p.bet < h.currentBet) return i;
  }
  return null;
}

/** Décisions possibles pour la place qui doit parler. */
export function pkLegal(h: PkHand): {
  seat: number | null;
  fold: boolean;
  check: boolean;
  call: number;
  /** Relance : bornes du total à atteindre (null : impossible). */
  raise: { min: number; max: number } | null;
} {
  const seat = h.toAct;
  if (seat === null || h.street === 'done')
    return { seat: null, fold: false, check: false, call: 0, raise: null };
  const p = h.seats[seat]!;
  const toCall = Math.max(0, h.currentBet - p.bet);
  const max = p.bet + p.stack;
  // Les autres joueurs encore capables de suivre une relance.
  const others = h.seats.some((q, i) => q && i !== seat && !q.folded && !q.allIn);
  // Relancer n'a de sens que si un autre joueur peut encore suivre.
  const canRaise = p.canRaise && max > h.currentBet && others;
  return {
    seat,
    fold: true,
    check: toCall === 0,
    call: Math.min(toCall, p.stack),
    raise: canRaise ? { min: Math.min(h.currentBet + h.minRaise, max), max } : null,
  };
}

/** Joue une décision de la place `seat` (l'état est modifié sur place). */
export function pkAct(h: PkHand, seat: number, action: PkAction): void {
  const legal = pkLegal(h);
  if (legal.seat !== seat) throw new PkIllegal('ce n’est pas ton tour');
  const p = h.seats[seat]!;
  switch (action.type) {
    case 'fold':
      p.folded = true;
      h.log.push({ seat, street: h.street, action: 'passe', amount: 0 });
      break;
    case 'check':
      if (!legal.check) throw new PkIllegal('il faut suivre ou passer');
      h.log.push({ seat, street: h.street, action: 'parole', amount: 0 });
      break;
    case 'call': {
      if (legal.check) throw new PkIllegal('rien à suivre');
      put(p, legal.call);
      h.log.push({ seat, street: h.street, action: 'suit', amount: legal.call });
      break;
    }
    case 'raise': {
      const r = legal.raise;
      if (!r) throw new PkIllegal('relance impossible');
      const to = action.to;
      if (to > r.max || (to < r.min && to !== r.max) || to <= h.currentBet)
        throw new PkIllegal(`relance entre ${r.min} et ${r.max}`);
      const increment = to - h.currentBet;
      const full = increment >= h.minRaise;
      put(p, to - p.bet);
      h.log.push({
        seat,
        street: h.street,
        action: h.currentBet === 0 ? 'mise' : 'relance',
        amount: to,
      });
      if (full) h.minRaise = increment;
      h.currentBet = to;
      for (const [i, q] of h.seats.entries()) {
        if (!q || i === seat || q.folded || q.allIn) continue;
        // Relance complète : tout le monde peut à nouveau relancer ; tapis incomplet : ceux qui avaient parlé
        // doivent seulement suivre ou passer.
        if (full) q.canRaise = true;
        else if (q.acted) q.canRaise = false;
        q.acted = false;
      }
      break;
    }
  }
  p.acted = true;
  h.steps++;
  const next = firstToAct(h, seat);
  if (next !== null) h.toAct = next;
  else advanceStreet(h);
}

function put(p: PkPlayer, amount: number): void {
  p.stack -= amount;
  p.bet += amount;
  p.total += amount;
  if (p.stack === 0) p.allIn = true;
}

/** Tour d'enchères clos : tour suivant, ou fin de la main (un seul joueur restant, ou abattage). */
function advanceStreet(h: PkHand): void {
  for (const p of h.seats) if (p) p.bet = 0;
  h.currentBet = 0;
  h.minRaise = h.blinds.big;
  const contenders = h.seats.filter((p) => p && !p.folded);
  if (contenders.length === 1 || h.street === 'river') return finish(h);
  if (h.street === 'preflop') {
    h.street = 'flop';
    h.board.push(draw(h), draw(h), draw(h));
  } else if (h.street === 'flop') {
    h.street = 'turn';
    h.board.push(draw(h));
  } else {
    h.street = 'river';
    h.board.push(draw(h));
  }
  for (const p of h.seats)
    if (p) {
      p.acted = false;
      p.canRaise = true;
    }
  // Après le flop, la parole est au premier joueur à gauche du bouton.
  const next = firstToAct(h, h.button);
  if (next !== null) h.toAct = next;
  else advanceStreet(h); // plus personne ne peut miser : on déroule le tableau
}

/** Fin de la main : pots par niveau de mise, partage, jetons indivisibles. */
function finish(h: PkHand): void {
  h.street = 'done';
  h.toAct = null;
  const live = h.seats.flatMap((p, i) => (p && !p.folded ? [i] : []));
  h.showdown = live.length > 1;
  const scores = new Map<number, number>();
  if (h.showdown) for (const i of live) scores.set(i, handScore([...h.seats[i]!.hole, ...h.board]));
  const levels = [...new Set(h.seats.flatMap((p) => (p && p.total > 0 ? [p.total] : [])))].sort(
    (a, b) => a - b,
  );
  // Pots : un par niveau de mise, fusionnés quand les prétendants sont les mêmes.
  const pots: { amount: number; eligible: number[] }[] = [];
  let prev = 0;
  for (const level of levels) {
    let amount = 0;
    for (const p of h.seats) if (p) amount += Math.max(0, Math.min(p.total, level) - prev);
    prev = level;
    let eligible = live.filter((i) => h.seats[i]!.total >= level);
    if (!eligible.length) eligible = live;
    const last = pots.at(-1);
    if (last && last.eligible.join() === eligible.join()) last.amount += amount;
    else pots.push({ amount, eligible });
  }
  // Jetons indivisibles : aux gagnants dans l'ordre à partir de la gauche du bouton.
  const oddOrder = order(h.seats, h.button);
  for (const { amount, eligible } of pots) {
    let winners = eligible;
    if (eligible.length > 1) {
      const best = Math.max(...eligible.map((i) => scores.get(i)!));
      winners = eligible.filter((i) => scores.get(i) === best);
    }
    const share = Math.floor(amount / winners.length);
    let odd = amount - share * winners.length;
    const pot: PkPotResult = { amount, winners: [] };
    for (const i of oddOrder.filter((x) => winners.includes(x))) {
      const got = share + (odd > 0 ? 1 : 0);
      if (odd > 0) odd--;
      h.won[i]! += got;
      pot.winners.push({ seat: i, amount: got });
    }
    h.pots.push(pot);
  }
  for (const [i, p] of h.seats.entries()) if (p) p.stack += h.won[i]!;
}

/** Total en jeu (pots et mises devant les joueurs). */
export const pkPot = (h: PkHand): number => h.seats.reduce((t, p) => t + (p?.total ?? 0), 0);

/** Nom de la meilleure main d'une place (abattage). */
export const pkHandName = (h: PkHand, seat: number): string =>
  handName(handScore([...h.seats[seat]!.hole, ...h.board]));

/** Décision par défaut quand le temps est écoulé : parole si possible, sinon passer. */
export const pkTimeoutAction = (h: PkHand): PkAction =>
  pkLegal(h).check ? { type: 'check' } : { type: 'fold' };
