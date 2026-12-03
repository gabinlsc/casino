import { createHash, createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  CLIENT_SEED_RE,
  Draws,
  fairBlock,
  fairDraws,
  fairU32Stream,
  hashSeed,
  isSeedHex,
  newDeck,
  roundClientSeed,
  roundDraws,
  shuffledShoe,
} from './fair';

const SERVER = 'a'.repeat(32) + '0123456789abcdef0123456789abcdef';

/** Statistique du χ² pour des comptes observés supposés uniformes. */
function chi2(counts: number[]): number {
  const total = counts.reduce((s, c) => s + c, 0);
  const e = total / counts.length;
  return counts.reduce((s, c) => s + (c - e) ** 2 / e, 0);
}

describe('équité prouvable : primitives', () => {
  it('empreinte et HMAC identiques à une implémentation indépendante (node:crypto)', () => {
    expect(hashSeed(SERVER)).toBe(createHash('sha256').update(SERVER).digest('hex'));
    const ref = createHmac('sha256', SERVER).update('client:7:2').digest();
    expect(Buffer.from(fairBlock(SERVER, 'client', 7, 2))).toEqual(ref);
  });

  it('flux 32 bits : octets gros-boutistes, blocs successifs par curseur', () => {
    const next = fairU32Stream(SERVER, 'c', 3);
    const expected = [0, 1].flatMap((cursor) => {
      const b = createHmac('sha256', SERVER).update(`c:3:${cursor}`).digest();
      return Array.from({ length: 8 }, (_, i) => b.readUInt32BE(i * 4));
    });
    expect(Array.from({ length: 16 }, next)).toEqual(expected);
  });

  it('vecteur de référence figé (toute modification de l’algorithme casse ce test)', () => {
    const d = fairDraws(SERVER, 'glsc', 1);
    expect([d.int(37), d.int(37), d.int(6), d.range(1, 100)]).toMatchSnapshot();
    expect(fairDraws(SERVER, 'glsc', 1).shuffle([1, 2, 3, 4, 5, 6, 7, 8])).toMatchSnapshot();
  });

  it('déterministe, et sensible à chaque entrée', () => {
    const a = fairDraws(SERVER, 'x', 0).u32();
    expect(fairDraws(SERVER, 'x', 0).u32()).toBe(a);
    expect(fairDraws(SERVER, 'x', 1).u32()).not.toBe(a);
    expect(fairDraws(SERVER, 'y', 0).u32()).not.toBe(a);
    expect(fairDraws('b'.repeat(64), 'x', 0).u32()).not.toBe(a);
  });

  it('graines : format et validation', () => {
    expect(isSeedHex(SERVER)).toBe(true);
    expect(isSeedHex('A'.repeat(64))).toBe(false);
    expect(isSeedHex('a'.repeat(63))).toBe(false);
    expect(CLIENT_SEED_RE.test('mon-graine_42')).toBe(true);
    expect(CLIENT_SEED_RE.test('')).toBe(false);
    expect(CLIENT_SEED_RE.test('a b')).toBe(false);
    expect(CLIENT_SEED_RE.test('x'.repeat(33))).toBe(false);
    expect(roundClientSeed('roulette', 42)).toBe('roulette-42');
    expect(roundDraws(SERVER, 'roulette', 42).u32()).toBe(
      fairDraws(SERVER, 'roulette-42', 0).u32(),
    );
  });
});

describe('équité prouvable : absence de biais', () => {
  it('rejet : les valeurs au-delà du dernier multiple complet sont écartées', () => {
    // n = 3 : limite = 4 294 967 295 (2^32 − 1). La valeur 2^32 − 1 doit être rejetée.
    const values = [2 ** 32 - 1, 2 ** 32 - 1, 5];
    const d = new Draws(() => values.shift()!);
    expect(d.int(3)).toBe(2);
    expect(d.used).toBe(3);
    // n = 2^31 + 1 : près de la moitié des valeurs sont rejetées.
    const v2 = [2 ** 31 + 1, 2 ** 31];
    expect(new Draws(() => v2.shift()!).int(2 ** 31 + 1)).toBe(2 ** 31);
  });

  it('propriété : int(n) toujours dans [0, n), et accepte tout tirage sous la limite', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 2 ** 32 }),
        fc.integer({ min: 0, max: 2 ** 32 - 1 }),
        (n, v) => {
          const limit = Math.floor(2 ** 32 / n) * n;
          const src = [v, 0];
          const d = new Draws(() => src.shift()!);
          const r = d.int(n);
          expect(r).toBeGreaterThanOrEqual(0);
          expect(r).toBeLessThan(n);
          expect(r).toBe(v < limit ? v % n : 0);
        },
      ),
    );
  });

  it('bornes invalides refusées', () => {
    const d = fairDraws(SERVER, 'x', 0);
    for (const n of [0, -1, 1.5, 2 ** 32 + 1]) expect(() => d.int(n)).toThrow(RangeError);
    expect(d.int(1)).toBe(0);
  });

  it('χ² : 37 cases de roulette sur 74 000 tirages', () => {
    const counts = new Array<number>(37).fill(0);
    const d = fairDraws(SERVER, 'chi2', 0);
    for (let i = 0; i < 74_000; i++) counts[d.int(37)]!++;
    // 36 degrés de liberté : seuil à 0,1 % ≈ 67,99.
    expect(chi2(counts)).toBeLessThan(67.99);
  });

  it('χ² : réels dans [0, 1) répartis en 20 classes', () => {
    const counts = new Array<number>(20).fill(0);
    const d = fairDraws(SERVER, 'float', 0);
    for (let i = 0; i < 40_000; i++) {
      const f = d.float();
      expect(f).toBeGreaterThanOrEqual(0);
      expect(f).toBeLessThan(1);
      counts[Math.floor(f * 20)]!++;
    }
    // 19 degrés de liberté : seuil à 0,1 % ≈ 43,82.
    expect(chi2(counts)).toBeLessThan(43.82);
  });

  it('Fisher-Yates : les 24 permutations de 4 éléments sont équiprobables', () => {
    const counts = new Map<string, number>();
    for (let nonce = 0; nonce < 24_000; nonce++) {
      const k = fairDraws(SERVER, 'perm', nonce).shuffle(['a', 'b', 'c', 'd']).join('');
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    expect(counts.size).toBe(24);
    // 23 degrés de liberté : seuil à 0,1 % ≈ 49,73.
    expect(chi2([...counts.values()])).toBeLessThan(49.73);
  });

  it('choix pondéré : proportions respectées', () => {
    const counts = [0, 0, 0];
    const d = fairDraws(SERVER, 'w', 0);
    for (let i = 0; i < 60_000; i++) counts[d.weighted([1, 2, 3])]!++;
    const expected = [10_000, 20_000, 30_000];
    const stat = counts.reduce((s, c, i) => s + (c - expected[i]!) ** 2 / expected[i]!, 0);
    expect(stat).toBeLessThan(13.82); // 2 ddl, 0,1 %
  });
});

describe('cartes', () => {
  it('jeu de 52 cartes distinctes, sabot de 6 jeux mélangé', () => {
    const deck = newDeck();
    expect(new Set(deck).size).toBe(52);
    expect(deck.slice(0, 5)).toEqual(['2c', '2d', '2h', '2s', '3c']);
    const shoe = shuffledShoe(fairDraws(SERVER, 'shoe', 0), 6);
    expect(shoe).toHaveLength(312);
    expect([...shoe].sort()).toEqual(Array.from({ length: 6 }, newDeck).flat().sort());
    expect(shoe.slice(0, 52)).not.toEqual(Array.from({ length: 6 }, newDeck).flat().slice(0, 52));
  });
});
