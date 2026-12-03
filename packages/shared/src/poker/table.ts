import { z } from 'zod';
import type { Card } from '../fair';
import { PK_MAX_SEATS, pkActionSchema } from './holdem';

export const POKER_CASH = 'poker-cash';
export const POKER_SNG = 'poker-sng';

/** Temps de décision ; pause entre deux mains (résultat affiché). */
export const PK_ACTION_MS = 20_000;
export const PK_PAUSE_MS = 5_000;
/**
 * Réserve de temps : quand le temps de décision est écoulé, la réserve prend le relais. Pleine à l'arrivée à la table,
 * elle se recharge de 5 s à chaque main jouée, jusqu'à 30 s.
 */
export const PK_BANK_MS = 30_000;
export const PK_BANK_REFILL_MS = 5_000;
/** Joueur déconnecté : il parle ou se couche aussitôt que c'est son tour (après ce délai de grâce). */
export const PK_DISCONNECT_GRACE_MS = 3_000;

/** Tables d'argent fictif : blinds et cave (de 20 à 100 grosses blinds, en jetons du casino). */
export const CASH_TABLES = [
  { id: 'poker-cash-1', name: 'Table 10/20', small: 10, big: 20, minBuyIn: 400, maxBuyIn: 2_000 },
  {
    id: 'poker-cash-2',
    name: 'Table 50/100',
    small: 50,
    big: 100,
    minBuyIn: 2_000,
    maxBuyIn: 10_000,
  },
  {
    id: 'poker-cash-3',
    name: 'Table 250/500',
    small: 250,
    big: 500,
    minBuyIn: 10_000,
    maxBuyIn: 50_000,
  },
] as const;
export type CashTableId = (typeof CASH_TABLES)[number]['id'];

/**
 * Sit & Go : 6 joueurs, inscription 500 jetons, 1 500 jetons de tournoi chacun. Il démarre quand la table est pleine.
 * Les blinds montent toutes les 4 minutes. Prix (aucune commission : tout le montant des inscriptions est
 * redistribué) : 65 % au 1er, 35 % au 2e.
 */
export const SNG_BUY_IN = 500;
export const SNG_STACK = 1_500;
export const SNG_SEATS = PK_MAX_SEATS;
export const SNG_LEVEL_MS = 4 * 60_000;
export const SNG_LEVELS = [
  [10, 20],
  [15, 30],
  [25, 50],
  [50, 100],
  [75, 150],
  [100, 200],
  [150, 300],
  [200, 400],
  [300, 600],
  [500, 1_000],
  [800, 1_600],
  [1_000, 2_000],
] as const;

/** Niveau de blinds après `elapsed` ms de tournoi. */
export function sngBlinds(elapsed: number): { small: number; big: number; level: number } {
  const level = Math.min(SNG_LEVELS.length - 1, Math.floor(Math.max(0, elapsed) / SNG_LEVEL_MS));
  const [small, big] = SNG_LEVELS[level]!;
  return { small, big, level: level + 1 };
}

/** Prix par place (1re, 2e). La somme vaut exactement le total des inscriptions. */
export function sngPrizes(players = SNG_SEATS): number[] {
  const pool = players * SNG_BUY_IN;
  const second = Math.floor((pool * 35) / 100);
  return [pool - second, second];
}

export const pokerSitSchema = z.object({
  requestId: z.string().min(8).max(64),
  seat: z
    .number()
    .int()
    .min(0)
    .max(PK_MAX_SEATS - 1),
  buyIn: z.number().int().positive(),
});
export const pokerTopUpSchema = z.object({
  requestId: z.string().min(8).max(64),
  amount: z.number().int().positive(),
});
export const pokerActSchema = z.object({
  hand: z.number().int().positive(),
  /** Nombre de décisions déjà jouées dans la main : une décision renvoyée n'est jouée qu'une fois. */
  step: z.number().int().min(0),
  action: pkActionSchema,
});
export const sngRegisterSchema = z.object({ requestId: z.string().min(8).max(64) });

export interface PokerSeatView {
  name: string;
  stack: number;
  /** Mise devant le joueur sur ce tour d'enchères. */
  bet: number;
  inHand: boolean;
  folded: boolean;
  allIn: boolean;
  sittingOut: boolean;
  /** Connexion temps réel perdue (il parle ou se couche d'office). */
  disconnected: boolean;
  /** Réserve de temps restante (ms). */
  bank: number;
  /** Cartes montrées à l'abattage (sinon null). */
  cards: Card[] | null;
  /** Fin de main : gain (pots remportés) et nom de la main montrée. */
  won: number | null;
  handName: string | null;
}

export interface PokerView {
  table: string;
  game: typeof POKER_CASH | typeof POKER_SNG;
  name: string;
  phase: 'waiting' | 'playing' | 'pause' | 'finished';
  /** Numéro de la main en cours ou à venir (= engagement de graine, vérifiable). */
  hand: number;
  serverHash: string;
  endsAt: number;
  serverNow: number;
  blinds: { small: number; big: number };
  button: number | null;
  seats: (PokerSeatView | null)[];
  board: Card[];
  /** Total des pots (mises du tour en cours comprises). */
  pot: number;
  toAct: number | null;
  /** Le joueur à parler puise dans sa réserve de temps. */
  usingBank: boolean;
  steps: number;
  legal: {
    check: boolean;
    call: number;
    raise: { min: number; max: number } | null;
  } | null;
  /** Main précédente : graine révélée, pots et gagnants. */
  previous: { hand: number; serverSeed: string } | null;
  /** Cave (tables) ; tournoi : niveau, prochaine hausse, places payées, classement des éliminés. */
  buyIn: { min: number; max: number } | null;
  tournament: {
    level: number;
    nextLevelAt: number;
    prizes: number[];
    players: number;
    /** Éliminés, du dernier au premier sorti : nom, place, prix. */
    results: { name: string; place: number; prize: number }[];
  } | null;
}

/** Ma place à une table : cartes (pendant la main) et numéro de place. */
export interface PokerMine {
  seat: number;
  hand: number | null;
  cards: Card[] | null;
  sittingOut: boolean;
}

/** Inscription au Sit & Go en formation. */
export interface SngLobby {
  /** Tournoi en formation (inscriptions ouvertes). */
  forming: { id: string; players: string[] } | null;
  /** Tournois en cours (à regarder). */
  running: { id: string; players: number; level: number }[];
  /** Mon tournoi (inscrit ou en cours). */
  mine: { id: string; status: 'registered' | 'playing' } | null;
}

export const pokerSitOutSchema = z.object({ sitOut: z.boolean() });

/** Historique d'une main : ce que voit un joueur (cartes des autres seulement si montrées à l'abattage). */
export interface PokerHandRecord {
  hand: number;
  game: typeof POKER_CASH | typeof POKER_SNG;
  table: string;
  tableName: string;
  at: string;
  blinds: { small: number; big: number };
  button: number;
  players: {
    seat: number;
    name: string;
    /** Tapis au début de la main. */
    stack: number;
    cards: Card[] | null;
    won: number;
    /** Gain net de la main (pots gagnés moins mises). */
    net: number;
    handName: string | null;
    me: boolean;
  }[];
  board: Card[];
  actions: { seat: number; street: string; action: string; amount: number }[];
  /** Graine révélée : la donne se vérifie. */
  serverSeed: string;
}
