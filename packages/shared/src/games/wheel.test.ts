import { describe, expect, it } from 'vitest';
import { Draws, fairDraws } from '../fair';
import { WHEELS, WHEEL_RISKS, playWheel, wheelBetSchema, wheelPayout, wheelRtp } from './wheel';
import { gameById } from './catalog';

describe('roue', () => {
  it('retour exact de 99 % sur chaque roue', () => {
    for (const risk of WHEEL_RISKS) {
      const w = WHEELS[risk];
      // Somme des multiplicateurs (dixièmes) = 9,9 × nombre de cases, en entiers.
      expect(w.reduce((a, b) => a + b, 0) * 10).toBe(99 * w.length);
      expect(wheelRtp(risk)).toBeCloseTo(0.99, 12);
    }
    expect(gameById('wheel')?.rtp).toBe(99);
  });

  it('composition des roues', () => {
    const count = (risk: keyof typeof WHEELS) =>
      WHEELS[risk].reduce<Record<number, number>>((m, x) => ({ ...m, [x]: (m[x] ?? 0) + 1 }), {});
    expect(count('low')).toEqual({ 0: 2, 12: 7, 15: 1 });
    expect(count('medium')).toEqual({ 0: 10, 15: 6, 20: 3, 48: 1 });
    expect(count('high')).toEqual({ 0: 29, 297: 1 });
  });

  it('gain arrondi au jeton inférieur', () => {
    expect(wheelPayout(10, 12)).toBe(12);
    expect(wheelPayout(1, 12)).toBe(1);
    expect(wheelPayout(7, 15)).toBe(10); // 10,5
    expect(wheelPayout(100, 297)).toBe(2_970);
    expect(wheelPayout(100, 0)).toBe(0);
  });

  it('mise : montant entier, risque connu', () => {
    expect(wheelBetSchema.safeParse({ amount: 10, risk: 'extreme' }).success).toBe(false);
    expect(wheelBetSchema.safeParse({ amount: 0, risk: 'low' }).success).toBe(false);
  });

  it('tirage : une case uniforme', () => {
    const bet = wheelBetSchema.parse({ amount: 100, risk: 'medium' });
    expect(playWheel(bet, new Draws(() => 11))).toEqual({
      outcome: { index: 11, multiplier: 48 },
      payout: 480,
    });
    expect(playWheel({ ...bet, risk: 'high' }, new Draws(() => 30)).outcome.index).toBe(0);
    const a = playWheel(bet, fairDraws('e'.repeat(64), 'c', 5));
    expect(playWheel(bet, fairDraws('e'.repeat(64), 'c', 5))).toEqual(a);
  });
});
