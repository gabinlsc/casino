import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';

/**
 * Équité prouvable. Toutes les fonctions sont pures et tournent à l'identique sur le serveur et dans le navigateur
 * (page « Vérifier une partie ») :
 *
 *   octets  = HMAC-SHA256(clé = graine serveur, message = `${graine client}:${nonce}:${curseur}`)  (curseur 0, 1, 2…)
 *   entiers = les octets lus 4 par 4 (gros-boutiste) → entiers de 0 à 2^32 − 1
 *   tirage dans [0, n) = rejet des entiers ≥ ⌊2^32 / n⌋ × n, puis reste de la division par n : aucun biais
 *   réel dans [0, 1) = 53 bits pris dans deux entiers
 *
 * La graine serveur (64 caractères hexadécimaux) est utilisée telle quelle, en texte, comme clé ; son empreinte
 * SHA-256 est publiée avant la première mise. Les tables partagées utilisent la même construction, avec une graine
 * engagée pour la manche et une graine « client » publique (voir `roundClientSeed`).
 */

export const SEED_HEX_LENGTH = 64;
export const CLIENT_SEED_RE = /^[A-Za-z0-9_-]{1,32}$/;

/** Empreinte publiée avant la mise : SHA-256 de la graine serveur (texte), en hexadécimal. */
export function hashSeed(serverSeed: string): string {
  return bytesToHex(sha256(utf8ToBytes(serverSeed)));
}

export function isSeedHex(s: string): boolean {
  return s.length === SEED_HEX_LENGTH && /^[0-9a-f]+$/.test(s);
}

/** Bloc n° `cursor` d'octets pseudo-aléatoires (32 octets). */
export function fairBlock(
  serverSeed: string,
  clientSeed: string,
  nonce: number,
  cursor: number,
): Uint8Array {
  return hmac(sha256, utf8ToBytes(serverSeed), utf8ToBytes(`${clientSeed}:${nonce}:${cursor}`));
}

/** Flux d'entiers sur 32 bits, bloc après bloc. */
export function fairU32Stream(serverSeed: string, clientSeed: string, nonce: number): () => number {
  let cursor = 0;
  let block: Uint8Array = new Uint8Array(0);
  let pos = 0;
  return () => {
    if (pos >= block.length) {
      block = fairBlock(serverSeed, clientSeed, nonce, cursor++);
      pos = 0;
    }
    const v =
      ((block[pos]! << 24) | (block[pos + 1]! << 16) | (block[pos + 2]! << 8) | block[pos + 3]!) >>>
      0;
    pos += 4;
    return v;
  };
}

const TWO_32 = 2 ** 32;

/** Tirages sans biais à partir d'une source d'entiers 32 bits uniformes. */
export class Draws {
  /** Nombre d'entiers 32 bits consommés (utile pour l'affichage de la vérification). */
  used = 0;

  constructor(private readonly src: () => number) {}

  u32(): number {
    this.used++;
    return this.src();
  }

  /** Entier uniforme dans [0, n), 1 ≤ n ≤ 2^32, par rejet. */
  int(n: number): number {
    if (!Number.isInteger(n) || n < 1 || n > TWO_32) throw new RangeError(`borne invalide : ${n}`);
    const limit = Math.floor(TWO_32 / n) * n;
    for (;;) {
      const v = this.u32();
      if (v < limit) return v % n;
    }
  }

  /** Entier uniforme dans [min, max] (bornes incluses). */
  range(min: number, max: number): number {
    return min + this.int(max - min + 1);
  }

  /** Réel uniforme dans [0, 1) sur 53 bits. */
  float(): number {
    const hi = this.u32();
    const lo = this.u32() >>> 11;
    return (hi * 2 ** 21 + lo) / 2 ** 53;
  }

  /** Mélange de Fisher-Yates (copie) : chaque permutation a exactement la même probabilité. */
  shuffle<T>(items: readonly T[]): T[] {
    const a = items.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = this.int(i + 1);
      [a[i], a[j]] = [a[j]!, a[i]!];
    }
    return a;
  }

  /** Choix pondéré : renvoie l'indice i avec une probabilité weights[i] / somme (poids entiers). */
  weighted(weights: readonly number[]): number {
    const total = weights.reduce((s, w) => s + w, 0);
    let r = this.int(total);
    for (let i = 0; i < weights.length; i++) {
      r -= weights[i]!;
      if (r < 0) return i;
    }
    /* c8 ignore next */
    throw new Error('inatteignable');
  }
}

/** Tirages d'une partie solo : graine serveur du joueur, sa graine client, le nonce de la partie. */
export function fairDraws(serverSeed: string, clientSeed: string, nonce: number): Draws {
  return new Draws(fairU32Stream(serverSeed, clientSeed, nonce));
}

/** Graine « client » publique d'une manche de table partagée (la graine serveur est engagée avant les mises). */
export function roundClientSeed(game: string, roundId: number): string {
  return `${game}-${roundId}`;
}

/** Tirages d'une manche de table partagée (roulette en direct, crash, poker…). */
export function roundDraws(serverSeed: string, game: string, roundId: number): Draws {
  return fairDraws(serverSeed, roundClientSeed(game, roundId), 0);
}

// ---------- Cartes ----------

export const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'] as const;
export const SUITS = ['c', 'd', 'h', 's'] as const;
export type Rank = (typeof RANKS)[number];
export type Suit = (typeof SUITS)[number];
/** Carte notée rang + couleur : « As » = as de pique, « Td » = dix de carreau. */
export type Card = `${Rank}${Suit}`;

/** Jeu de 52 cartes dans l'ordre canonique (2c, 2d, 2h, 2s, 3c…). */
export function newDeck(): Card[] {
  return RANKS.flatMap((r) => SUITS.map((s): Card => `${r}${s}`));
}

/** Sabot de `decks` jeux, mélangé par Fisher-Yates. */
export function shuffledShoe(draws: Draws, decks = 1): Card[] {
  const shoe: Card[] = [];
  for (let i = 0; i < decks; i++) shoe.push(...newDeck());
  return draws.shuffle(shoe);
}
