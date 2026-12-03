import { describe, expect, it } from 'vitest';
import { fairDraws } from '../fair';
import {
  POCKETS,
  RED_NUMBERS,
  ROULETTE_BETS,
  WHEEL_ORDER,
  normalizeRouletteBet,
  pocketColor,
  rouletteBetKey,
  rouletteBetSchema,
  roulettePayout,
  rouletteStake,
  spinRoulette,
} from './roulette';

describe('roulette européenne', () => {
  it('tapis : 157 mises distinctes, toutes de taille 1, 2, 3, 4, 6, 12 ou 18', () => {
    const counts = new Map<number, number>();
    for (const b of ROULETTE_BETS)
      counts.set(b.numbers.length, (counts.get(b.numbers.length) ?? 0) + 1);
    // 37 pleins, 57 + 3 chevaux, 12 + 2 transversales, 22 + 1 carrés, 11 sixains, 3 + 3 colonnes/douzaines, 6 chances.
    expect(Object.fromEntries(counts)).toEqual({ 1: 37, 2: 60, 3: 14, 4: 23, 6: 11, 12: 6, 18: 6 });
    expect(new Set(ROULETTE_BETS.map((b) => b.key)).size).toBe(ROULETTE_BETS.length);
  });

  it('cylindre et couleurs', () => {
    expect([...WHEEL_ORDER].sort((a, b) => a - b)).toEqual(Array.from({ length: 37 }, (_, i) => i));
    expect(RED_NUMBERS.size).toBe(18);
    expect([pocketColor(0), pocketColor(1), pocketColor(2)]).toEqual(['vert', 'rouge', 'noir']);
  });

  it('retour au joueur EXACT : 36/37 pour chaque mise du tapis (calcul exhaustif)', () => {
    for (const b of ROULETTE_BETS) {
      let back = 0;
      for (let p = 0; p < POCKETS; p++)
        back += roulettePayout({ bets: [{ key: b.key, amount: 37 }] }, p);
      expect(back / (37 * POCKETS), b.label).toBe(36 / 37);
    }
  });

  it('gains : plein 35:1, cheval 17:1, chance simple 1:1, zéro perd les chances simples', () => {
    const k = (ns: number[]) => rouletteBetKey(ns)!;
    expect(roulettePayout({ bets: [{ key: k([17]), amount: 10 }] }, 17)).toBe(360);
    expect(roulettePayout({ bets: [{ key: k([17, 20]), amount: 10 }] }, 20)).toBe(180);
    const red = ROULETTE_BETS.find((b) => b.label === 'Rouge')!.key;
    expect(roulettePayout({ bets: [{ key: red, amount: 10 }] }, 1)).toBe(20);
    expect(roulettePayout({ bets: [{ key: red, amount: 10 }] }, 0)).toBe(0);
    expect(roulettePayout({ bets: [{ key: k([0, 1, 2, 3]), amount: 10 }] }, 0)).toBe(90);
  });

  it('clés : mises inexistantes refusées, doublons regroupés', () => {
    expect(rouletteBetKey([3, 4])).toBeNull(); // pas adjacents sur le tapis
    expect(rouletteBetKey([2, 1])).toBe('1-2');
    expect(rouletteBetSchema.safeParse({ bets: [{ key: '3-4', amount: 1 }] }).success).toBe(false);
    expect(rouletteBetSchema.safeParse({ bets: [{ key: '7', amount: 0 }] }).success).toBe(false);
    expect(rouletteBetSchema.safeParse({ bets: [] }).success).toBe(false);
    const bet = normalizeRouletteBet({
      bets: [
        { key: '7', amount: 5 },
        { key: '7', amount: 6 },
        { key: '8', amount: 1 },
      ],
    });
    expect(bet.bets).toEqual([
      { key: '7', amount: 11 },
      { key: '8', amount: 1 },
    ]);
    expect(rouletteStake(bet)).toBe(12);
  });

  it('tirage : chaque case dans [0, 36]', () => {
    const d = fairDraws('a'.repeat(64), 'r', 0);
    for (let i = 0; i < 1000; i++) {
      const p = spinRoulette(d);
      expect(p).toBeGreaterThanOrEqual(0);
      expect(p).toBeLessThan(37);
    }
  });
});
