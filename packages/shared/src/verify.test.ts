import { createHash, createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { fairDraws, newDeck, roundDraws } from './fair';
import { VERIFIERS, sharedRoundInputs, verify } from './verify';

const SEED = 'f'.repeat(64);

describe('vérification d’une partie', () => {
  it('empreinte, bloc brut et tirages identiques au calcul du serveur', () => {
    const r = verify({ serverSeed: SEED, clientSeed: 'abc', nonce: 4, game: 'entier' });
    expect(r.hash).toBe(createHash('sha256').update(SEED).digest('hex'));
    expect(r.hashMatches).toBeNull();
    expect(r.firstBlock).toBe(createHmac('sha256', SEED).update('abc:4:0').digest('hex'));
    const d = fairDraws(SEED, 'abc', 4);
    expect(r.lines[0]!.value).toBe(Array.from({ length: 8 }, () => d.u32()).join(' '));
  });

  it('empreinte attendue : correspondance insensible à la casse et aux espaces', () => {
    const { hash } = verify({ serverSeed: SEED, clientSeed: 'a', nonce: 0, game: 'entier' });
    const ok = verify({
      serverSeed: SEED,
      clientSeed: 'a',
      nonce: 0,
      game: 'entier',
      expectedHash: ` ${hash.toUpperCase()} `,
    });
    expect(ok.hashMatches).toBe(true);
    const ko = verify({
      serverSeed: SEED,
      clientSeed: 'a',
      nonce: 0,
      game: 'entier',
      expectedHash: '00',
    });
    expect(ko.hashMatches).toBe(false);
  });

  it('cartes : le mélange vérifié est celui de la table partagée', () => {
    const r = verify({ serverSeed: SEED, game: 'cartes', ...sharedRoundInputs('poker', 12) });
    const cards = r.lines[0]!.value.split(' ');
    expect(new Set(cards).size).toBe(52);
    expect(cards).toEqual(roundDraws(SEED, 'poker', 12).shuffle(newDeck()));
  });

  it('jeu inconnu refusé ; chaque vérificateur a un identifiant unique', () => {
    expect(() => verify({ serverSeed: SEED, clientSeed: 'a', nonce: 0, game: 'nope' })).toThrow();
    expect(new Set(VERIFIERS.map((v) => v.id)).size).toBe(VERIFIERS.length);
  });
});

describe('vérificateurs des jeux', () => {
  it('roulette : la case affichée est celle du serveur', () => {
    const r = verify({ serverSeed: SEED, clientSeed: 'c', nonce: 3, game: 'roulette' });
    const n = fairDraws(SEED, 'c', 3).int(37);
    expect(r.lines[0]!.value.startsWith(`${n} (`)).toBe(true);
  });
});
