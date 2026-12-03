import { describe, expect, it } from 'vitest';
import {
  DAILY_BASE,
  MAX_CHIPS,
  REFILL_TO,
  dailyBonus,
  formatChips,
  isChipAmount,
  nextStreak,
  refillAmount,
} from './economy';

describe('barème', () => {
  it('bonus quotidien : 1 000, +100 par jour consécutif, plafonné à 7 jours de série', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 30].map(dailyBonus)).toEqual([
      1000, 1100, 1200, 1300, 1400, 1500, 1600, 1700, 1700, 1700,
    ]);
    expect(dailyBonus(0)).toBe(DAILY_BASE);
    expect(dailyBonus(2.7)).toBe(1100);
  });

  it('série : continue si le dernier bonus date d’hier, sinon repart à 1', () => {
    expect(nextStreak(null, '2026-12-02')).toBe(1);
    expect(nextStreak({ day: '2026-12-02', streak: 4 }, '2026-12-02')).toBe(5);
    expect(nextStreak({ day: '2026-11-30', streak: 4 }, '2026-12-02')).toBe(1);
  });

  it('renflouement : sous 100 seulement, jusqu’à 2 000 exactement', () => {
    expect(refillAmount(0)).toBe(REFILL_TO);
    expect(refillAmount(99)).toBe(1901);
    expect(refillAmount(100)).toBe(0);
    expect(refillAmount(5000)).toBe(0);
    for (let b = 0; b < 100; b++) expect(b + refillAmount(b)).toBe(REFILL_TO);
  });

  it('montants : entiers, positifs, bornés', () => {
    expect(isChipAmount(0)).toBe(true);
    expect(isChipAmount(MAX_CHIPS)).toBe(true);
    for (const bad of [-1, 1.5, NaN, Infinity, MAX_CHIPS + 1, '10', null])
      expect(isChipAmount(bad)).toBe(false);
  });

  it('affichage à la française', () => {
    expect(formatChips(12345).replace(/\s/g, ' ')).toBe('12 345');
  });
});
