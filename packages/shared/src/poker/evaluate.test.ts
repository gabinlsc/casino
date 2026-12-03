import { describe, expect, it } from 'vitest';
import { fairDraws, newDeck, type Card } from '../fair';
import { handName, handScore, scoreCategory } from './evaluate';

const h = (s: string) => s.split(' ') as Card[];
const score = (s: string) => handScore(h(s));

describe('évaluation des mains', () => {
  it('catégories et noms', () => {
    expect(handName(score('As Ks Qs Js Ts 2d 3c'))).toBe('Quinte flush royale');
    expect(handName(score('5d 4d 3d 2d Ad Kc Kh'))).toBe('Quinte flush au 5');
    expect(handName(score('9c 9d 9h 9s 2d 3c 4h'))).toBe('Carré de 9');
    expect(handName(score('Qc Qd Qh 4s 4d 4c 2h'))).toBe('Full aux dames par les 4');
    expect(handName(score('Ah 9h 7h 4h 2h Kc Kd'))).toBe('Couleur au as');
    expect(handName(score('Ac 2d 3h 4s 5d Kc Kh'))).toBe('Suite au 5');
    expect(handName(score('9c Td Jh Qs Kd Kc 2h'))).toBe('Suite au roi');
    expect(handName(score('7c 7d 7h As Kd 2c 3h'))).toBe('Brelan de 7');
    expect(handName(score('Jc Jd 4h 4s Ad 2c 2h'))).toBe('Double paire, valets et 4');
    expect(handName(score('Kc Kd 4h 9s Ad 2c 7h'))).toBe('Paire de rois');
    expect(handName(score('Kc Jd 4h 9s Ad 2c 7h'))).toBe('Carte haute as');
  });

  it('départages : kickers, meilleure double paire, roue la plus basse des suites', () => {
    // Même paire, kicker différent.
    expect(score('Ac Ad Kh 7s 2c')).toBeGreaterThan(score('Ah As Qh 7d 2d'));
    // Trois paires : seules les deux meilleures comptent, le kicker est la meilleure carte restante.
    expect(score('Kc Kd 9h 9s 5c 5d 2h')).toBe(score('Kh Ks 9c 9d 5h 5s 3c'));
    expect(score('Kc Kd 9h 9s 5c 5d Ah')).toBeGreaterThan(score('Kh Ks 9c 9d 5h 5s Qc'));
    // La roue est la plus petite suite.
    expect(score('Ac 2d 3h 4s 5d')).toBeLessThan(score('2c 3d 4h 5s 6d'));
    // Couleur : 5 meilleures cartes de la couleur, la 6e ne compte pas.
    expect(score('Ah Kh 9h 7h 4h 2h')).toBe(score('Ah Kh 9h 7h 4h 3h'));
    // Le tableau joue : égalité.
    expect(score('2c 3d As Ks Qs Js Ts')).toBe(score('4c 5d As Ks Qs Js Ts'));
    // Full : meilleur brelan d'abord, deux brelans.
    expect(handName(score('3c 3d 3h 9s 9d 9c 2h'))).toBe('Full aux 9 par les 3');
  });

  it('les 2 598 960 mains de 5 cartes : nombre exact de chaque catégorie', () => {
    const deck = newDeck();
    const counts = new Array<number>(9).fill(0);
    const hand: Card[] = [];
    for (let a = 0; a < 52; a++)
      for (let b = a + 1; b < 52; b++)
        for (let c = b + 1; c < 52; c++)
          for (let d = c + 1; d < 52; d++)
            for (let e = d + 1; e < 52; e++) {
              hand[0] = deck[a]!;
              hand[1] = deck[b]!;
              hand[2] = deck[c]!;
              hand[3] = deck[d]!;
              hand[4] = deck[e]!;
              counts[scoreCategory(handScore(hand))]!++;
            }
    expect(counts).toEqual([1_302_540, 1_098_240, 123_552, 54_912, 10_200, 5_108, 3_744, 624, 40]);
  }, 120_000);

  it('7 cartes : identique au meilleur des 21 choix de 5 cartes, sur 20 000 mains tirées', () => {
    for (let i = 0; i < 20_000; i++) {
      const seven = fairDraws('c'.repeat(64), 'eval', i).shuffle(newDeck()).slice(0, 7);
      let best = -1;
      for (let a = 0; a < 7; a++)
        for (let b = a + 1; b < 7; b++) {
          const five = seven.filter((_, k) => k !== a && k !== b);
          best = Math.max(best, handScore(five));
        }
      expect(handScore(seven)).toBe(best);
    }
  });
});
