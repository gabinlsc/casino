/**
 * Catalogue des jeux du casino. `ready` passe à vrai quand le jeu est livré ; `profileOnly` : tables à plusieurs,
 * réservées aux profils glsc.fr (pas aux invités).
 */
export type GameCategory = 'machines' | 'tables' | 'instantanes' | 'direct' | 'poker';

export interface GameInfo {
  id: string;
  name: string;
  category: GameCategory;
  /** Une phrase, affichée sur la carte du jeu. */
  pitch: string;
  /** Retour théorique au joueur, en %, documenté dans les règles (null : sans objet, ex. poker entre joueurs). */
  rtp: number | null;
  profileOnly: boolean;
  /** Mise maximale par partie (null : sans objet, ex. poker où l'on achète une place). */
  maxBet: number | null;
  ready: boolean;
  /** Couleur de la carte (classe Tailwind du design system). */
  color: 'banana' | 'mint' | 'coral' | 'sky' | 'peach' | 'lilac';
}

export const GAME_CATEGORIES: { id: GameCategory; label: string }[] = [
  { id: 'machines', label: 'Machines à sous' },
  { id: 'tables', label: 'Jeux de table' },
  { id: 'instantanes', label: 'Jeux instantanés' },
  { id: 'direct', label: 'Tables en direct' },
  { id: 'poker', label: 'Poker' },
];

const g = (
  id: string,
  name: string,
  category: GameCategory,
  pitch: string,
  rtp: number | null,
  color: GameInfo['color'],
  maxBet: number | null,
  profileOnly = false,
): GameInfo => ({
  id,
  name,
  category,
  pitch,
  rtp,
  color,
  maxBet,
  profileOnly,
  ready: READY.has(id),
});

/** Jeux livrés (les autres sont annoncés « Bientôt »). */
const READY = new Set([
  'roulette',
  'slots-fruits',
  'slots-ocean',
  'slots-space',
  'blackjack',
  'video-poker',
  'baccarat',
  'dice',
  'wheel',
  'plinko',
  'crash',
  'mines',
  'roulette-live',
  'blackjack-live',
  'poker-cash',
  'poker-sng',
]);

export const GAMES: GameInfo[] = [
  // prettier-ignore
  ...[
    g('slots-fruits', 'Fruits Pop', 'machines', 'La machine à fruits, 5 rouleaux et 20 lignes.', 96.0, 'banana', 1_000),
    g('slots-ocean', 'Océan', 'machines', 'Plongée en eaux profondes, jokers et tours gratuits.', 96.01, 'sky', 1_000),
    g('slots-space', 'Cosmos', 'machines', 'Planètes alignées, gros multiplicateurs.', 95.99, 'lilac', 1_000),
    g('roulette', 'Roulette européenne', 'tables', 'Un seul zéro, toutes les mises classiques.', 97.3, 'mint', 10_000),
    g('blackjack', 'Blackjack', 'tables', '6 jeux, la banque reste sur 17 souple, 3 pour 2.', 99.6, 'coral', 5_000),
    g('video-poker', 'Vidéo poker', 'tables', 'Jacks or Better 9/6, à toi de garder les bonnes cartes.', 99.54, 'peach', 1_000),
    g('baccarat', 'Baccarat', 'tables', 'Joueur, banque ou égalité : règles de tirage officielles.', 98.94, 'sky', 10_000),
    g('crash', 'Crash', 'instantanes', 'La courbe monte… encaisse avant qu’elle s’écrase.', 99, 'coral', 10_000),
    g('mines', 'Mines', 'instantanes', 'Une grille 5×5, des mines cachées, à toi de t’arrêter.', 99, 'mint', 5_000),
    g('plinko', 'Plinko', 'instantanes', 'La bille rebondit de clou en clou jusqu’au multiplicateur.', 98.98, 'banana', 5_000),
    g('dice', 'Dés', 'instantanes', 'Choisis ta chance, de 1 à 98 %.', 99, 'lilac', 10_000),
    g('wheel', 'Roue', 'instantanes', 'Une roue, trois niveaux de risque.', 99, 'peach', 5_000),
    g('roulette-live', 'Roulette en direct', 'direct', 'Une bille toutes les 30 secondes, avec tout le monde.', 97.3, 'mint', 10_000, true),
    g('blackjack-live', 'Blackjack en direct', 'direct', 'Cinq places autour du croupier.', 99.6, 'coral', 5_000, true),
    g('poker-cash', 'Poker — tables', 'poker', 'Texas Hold’em sans limite, 6 joueurs, sans commission.', null, 'sky', null, true),
    g('poker-sng', 'Poker — Sit & Go', 'poker', 'Tournoi jusqu’à 6 joueurs, sans commission : tout est redistribué.', null, 'lilac', null, true),
  ],
];

export const gameById = (id: string): GameInfo | undefined => GAMES.find((x) => x.id === id);
