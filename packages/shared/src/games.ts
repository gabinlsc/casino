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
  profileOnly = false,
): GameInfo => ({ id, name, category, pitch, rtp, color, profileOnly, ready: false });

export const GAMES: GameInfo[] = [
  g(
    'slots-fruits',
    'Fruits Pop',
    'machines',
    'La machine à fruits, 5 rouleaux et 20 lignes.',
    96,
    'banana',
  ),
  g(
    'slots-ocean',
    'Océan',
    'machines',
    'Plongée en eaux profondes, jokers et tours gratuits.',
    96,
    'sky',
  ),
  g('slots-space', 'Cosmos', 'machines', 'Planètes alignées, gros multiplicateurs.', 96, 'lilac'),
  g(
    'roulette',
    'Roulette européenne',
    'tables',
    'Un seul zéro, toutes les mises classiques.',
    97.3,
    'mint',
  ),
  g(
    'blackjack',
    'Blackjack',
    'tables',
    '6 jeux, la banque reste sur 17 souple, 3 pour 2.',
    99.5,
    'coral',
  ),
  g(
    'video-poker',
    'Vidéo poker',
    'tables',
    'Jacks or Better 9/6, à vous de garder les bonnes cartes.',
    99.54,
    'peach',
  ),
  g(
    'baccarat',
    'Baccarat',
    'tables',
    'Joueur, banque ou égalité : règles de tirage officielles.',
    98.94,
    'sky',
  ),
  g(
    'crash',
    'Crash',
    'instantanes',
    'La courbe monte… encaissez avant qu’elle s’écrase.',
    99,
    'coral',
  ),
  g(
    'mines',
    'Mines',
    'instantanes',
    'Une grille 5×5, des mines cachées, à vous de vous arrêter.',
    99,
    'mint',
  ),
  g(
    'plinko',
    'Plinko',
    'instantanes',
    'La bille rebondit de clou en clou jusqu’au multiplicateur.',
    99,
    'banana',
  ),
  g('dice', 'Dés', 'instantanes', 'Choisissez votre chance, de 1 à 98 %.', 99, 'lilac'),
  g('wheel', 'Roue', 'instantanes', 'Une roue, trois niveaux de risque.', 99, 'peach'),
  g(
    'roulette-live',
    'Roulette en direct',
    'direct',
    'Une bille toutes les 30 secondes, avec tout le monde.',
    97.3,
    'mint',
    true,
  ),
  g(
    'blackjack-live',
    'Blackjack en direct',
    'direct',
    'Cinq places autour du croupier.',
    99.5,
    'coral',
    true,
  ),
  g(
    'poker-cash',
    'Poker — tables',
    'poker',
    'Texas Hold’em sans limite, 6 joueurs, sans commission.',
    null,
    'sky',
    true,
  ),
  g(
    'poker-sng',
    'Poker — Sit & Go',
    'poker',
    'Tournoi à 6, les deux premiers sont payés.',
    null,
    'lilac',
    true,
  ),
];

export const gameById = (id: string): GameInfo | undefined => GAMES.find((x) => x.id === id);
