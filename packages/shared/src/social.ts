import { GAMES, gameById } from './games/catalog';

/**
 * Défis du jour, succès et classements : règles pures, partagées par le serveur (qui calcule et crédite) et le site
 * (qui affiche). Seules les vraies parties comptent (jamais l'entraînement).
 */

// ---------------------------------------------------------------------------------------------------------------------
// Statistiques
// ---------------------------------------------------------------------------------------------------------------------

/** Statistiques d'un jeu sur une période : parties, parties gagnantes (gain > mise), meilleur multiplicateur. */
export interface GameStats {
  plays: number;
  wins: number;
  /** Meilleur gain / mise (0 si aucune partie ; jamais compté pour le poker). */
  maxMult: number;
}

export type StatsByGame = Record<string, GameStats>;

/** Le multiplicateur n'a pas de sens au poker (une « partie » y est une place à table ou un tournoi). */
export const multCounts = (game: string): boolean => !game.startsWith('poker');

function sum(stats: StatsByGame, game: string | undefined, key: 'plays' | 'wins'): number {
  if (game) return stats[game]?.[key] ?? 0;
  return Object.values(stats).reduce((n, s) => n + s[key], 0);
}

function best(stats: StatsByGame, game: string | undefined): number {
  if (game) return multCounts(game) ? (stats[game]?.maxMult ?? 0) : 0;
  return Object.entries(stats).reduce(
    (m, [g, s]) => (multCounts(g) ? Math.max(m, s.maxMult) : m),
    0,
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Défis du jour
// ---------------------------------------------------------------------------------------------------------------------

/** Objectif d'un défi : nombre de parties, de parties gagnées, multiplicateur atteint, jeux différents. */
export interface ChallengeGoal {
  kind: 'plays' | 'wins' | 'mult' | 'games';
  /** Jeu visé (absent : tous les jeux). */
  game?: string;
  target: number;
}

export interface ChallengeDef extends ChallengeGoal {
  id: string;
  reward: number;
}

const ch = (
  id: string,
  kind: ChallengeGoal['kind'],
  target: number,
  reward: number,
  game?: string,
): ChallengeDef => ({ id, kind, target, reward, ...(game ? { game } : {}) });

/**
 * Trois familles : un défi général, un défi sur un jeu précis, un défi de réussite. Chaque jour (heure de Paris),
 * un défi de chaque famille est tiré de façon déterministe : le même pour tout le monde.
 */
// prettier-ignore
export const CHALLENGES: readonly (readonly ChallengeDef[])[] = [
  [
    ch('plays-20', 'plays', 20, 200),
    ch('plays-40', 'plays', 40, 300),
    ch('games-3', 'games', 3, 250),
    ch('games-5', 'games', 5, 400),
  ],
  [
    ch('roulette-10', 'plays', 10, 150, 'roulette'),
    ch('blackjack-10', 'plays', 10, 200, 'blackjack'),
    ch('video-poker-15', 'plays', 15, 200, 'video-poker'),
    ch('baccarat-10', 'plays', 10, 150, 'baccarat'),
    ch('dice-20', 'plays', 20, 150, 'dice'),
    ch('plinko-20', 'plays', 20, 150, 'plinko'),
    ch('mines-10', 'plays', 10, 200, 'mines'),
    ch('crash-10', 'plays', 10, 200, 'crash'),
    ch('wheel-15', 'plays', 15, 150, 'wheel'),
    ch('slots-fruits-25', 'plays', 25, 200, 'slots-fruits'),
    ch('slots-ocean-25', 'plays', 25, 200, 'slots-ocean'),
    ch('slots-space-25', 'plays', 25, 200, 'slots-space'),
    ch('roulette-live-5', 'plays', 5, 250, 'roulette-live'),
    ch('blackjack-live-5', 'plays', 5, 250, 'blackjack-live'),
  ],
  [
    ch('wins-10', 'wins', 10, 250),
    ch('wins-blackjack-5', 'wins', 5, 250, 'blackjack'),
    ch('wins-baccarat-5', 'wins', 5, 200, 'baccarat'),
    ch('mult-10', 'mult', 10, 300),
    ch('mult-crash-3', 'mult', 3, 200, 'crash'),
    ch('mult-mines-3', 'mult', 3, 200, 'mines'),
    ch('mult-dice-4', 'mult', 4, 200, 'dice'),
    ch('mult-plinko-5', 'mult', 5, 250, 'plinko'),
  ],
];

/** Empreinte FNV-1a 32 bits (tirage déterministe des défis du jour). */
function fnv(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h;
}

/** Les trois défis d'un jour de Paris (AAAA-MM-JJ). */
export function dailyChallenges(day: string): ChallengeDef[] {
  return CHALLENGES.map((pool, i) => pool[fnv(`${day}#${i}`) % pool.length]!);
}

/** Progression d'un objectif d'après les statistiques de la période. */
export function goalProgress(goal: ChallengeGoal, stats: StatsByGame): number {
  switch (goal.kind) {
    case 'plays':
      return sum(stats, goal.game, 'plays');
    case 'wins':
      return sum(stats, goal.game, 'wins');
    case 'mult':
      return best(stats, goal.game);
    case 'games':
      return Object.values(stats).filter((s) => s.plays > 0).length;
  }
}

const gameName = (id: string) => gameById(id)?.name ?? id;

/** Intitulé d'un objectif, en français. */
export function goalLabel(goal: ChallengeGoal): string {
  const where = goal.game ? ` au jeu « ${gameName(goal.game)} »` : '';
  switch (goal.kind) {
    case 'plays':
      return `Jouer ${goal.target} parties${where}`;
    case 'wins':
      return `Gagner ${goal.target} parties${where}`;
    case 'mult':
      return `Décrocher un gain d’au moins ×${goal.target} la mise${where}`;
    case 'games':
      return `Jouer à ${goal.target} jeux différents`;
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Succès (permanents)
// ---------------------------------------------------------------------------------------------------------------------

/** Statistiques de toujours, pour les succès. */
export interface LifetimeStats {
  byGame: StatsByGame;
  /** Tournois Sit & Go gagnés (1re place). */
  sngWins: number;
  /** Meilleure série de bonus quotidiens. */
  bestStreak: number;
  /** Défis du jour réussis (récompense touchée). */
  challenges: number;
}

export interface AchievementDef {
  id: string;
  emoji: string;
  name: string;
  description: string;
  reward: number;
  target: number;
  /** Progression en multiplicateur (affichée « ×2 / ×10 »). */
  mult?: boolean;
  progress: (s: LifetimeStats) => number;
}

/** Jeux livrés : « Touche-à-tout » demande d'y avoir tous joué. */
export const READY_GAME_COUNT = GAMES.filter((g) => g.ready).length;

const plays = (s: LifetimeStats) => goalProgress({ kind: 'plays', target: 0 }, s.byGame);
const wins = (s: LifetimeStats) => goalProgress({ kind: 'wins', target: 0 }, s.byGame);
const mult = (s: LifetimeStats) => goalProgress({ kind: 'mult', target: 0 }, s.byGame);
const games = (s: LifetimeStats) => goalProgress({ kind: 'games', target: 0 }, s.byGame);

// prettier-ignore
export const ACHIEVEMENTS: readonly AchievementDef[] = [
  { id: 'first-play', emoji: '🎲', name: 'Premiers pas', description: 'Jouer une première partie', reward: 100, target: 1, progress: plays },
  { id: 'plays-100', emoji: '🎰', name: 'Habitué', description: 'Jouer 100 parties', reward: 500, target: 100, progress: plays },
  { id: 'plays-1000', emoji: '🏛️', name: 'Pilier du casino', description: 'Jouer 1 000 parties', reward: 2_000, target: 1_000, progress: plays },
  { id: 'wins-10', emoji: '🎯', name: 'Ça tourne bien', description: 'Gagner 10 parties', reward: 300, target: 10, progress: wins },
  { id: 'wins-100', emoji: '🏆', name: 'Main heureuse', description: 'Gagner 100 parties', reward: 1_000, target: 100, progress: wins },
  { id: 'mult-10', emoji: '✨', name: 'Coup de chance', description: 'Gagner au moins 10 fois sa mise en une partie', reward: 300, target: 10, mult: true, progress: mult },
  { id: 'mult-100', emoji: '💎', name: 'Jackpot', description: 'Gagner au moins 100 fois sa mise en une partie', reward: 1_000, target: 100, mult: true, progress: mult },
  { id: 'games-5', emoji: '🧭', name: 'Curieux', description: 'Jouer à 5 jeux différents', reward: 300, target: 5, progress: games },
  { id: 'games-all', emoji: '🎪', name: 'Touche-à-tout', description: `Jouer aux ${READY_GAME_COUNT} jeux du casino`, reward: 2_000, target: READY_GAME_COUNT, progress: games },
  { id: 'sng-win', emoji: '👑', name: 'Champion', description: 'Gagner un Sit & Go', reward: 1_000, target: 1, progress: (s) => s.sngWins },
  { id: 'streak-7', emoji: '📅', name: 'Fidèle', description: 'Toucher le bonus quotidien 7 jours d’affilée', reward: 500, target: 7, progress: (s) => s.bestStreak },
  { id: 'challenges-10', emoji: '🔥', name: 'Relève les défis', description: 'Réussir 10 défis du jour', reward: 500, target: 10, progress: (s) => s.challenges },
];

export const achievementById = (id: string): AchievementDef | undefined =>
  ACHIEVEMENTS.find((a) => a.id === id);

// ---------------------------------------------------------------------------------------------------------------------
// Vues (API)
// ---------------------------------------------------------------------------------------------------------------------

export interface ChallengeView {
  id: string;
  /** Progression en multiplicateur. */
  mult: boolean;
  label: string;
  target: number;
  progress: number;
  reward: number;
  /** Récompense déjà touchée. */
  claimed: boolean;
}

export interface AchievementView {
  id: string;
  mult: boolean;
  emoji: string;
  name: string;
  description: string;
  target: number;
  progress: number;
  reward: number;
  claimed: boolean;
}

export interface RewardsView {
  day: string;
  challenges: ChallengeView[];
  achievements: AchievementView[];
}

/** Onglets des classements. */
export const BOARDS = ['fortune', 'semaine', 'jeu', 'coup', 'poker-cash', 'poker-sng'] as const;
export type BoardId = (typeof BOARDS)[number];

/** Classement « plus gros coup » : en multiplicateur ou en jetons gagnés (gain − mise). */
export type HitMetric = 'mult' | 'chips';

export interface BoardRow {
  rank: number;
  name: string;
  /** Valeur classée (jetons, multiplicateur ×100 arrondi, points…). */
  value: number;
  /** Précision affichée (ex. jeu du coup, places). */
  detail?: string;
}

export interface BoardView {
  board: BoardId;
  game: string | null;
  metric: HitMetric | null;
  /** Début de la période (ISO) : mois, semaine, ou null (de toujours). */
  since: string | null;
  rows: BoardRow[];
  /** Mon rang DANS CET ONGLET (null : pas classé, ou invité). */
  me: BoardRow | null;
  /** Nombre de classés. */
  total: number;
}

export interface SeasonView {
  month: string;
  rows: BoardRow[];
}
