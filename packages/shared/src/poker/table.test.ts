import { describe, expect, it } from 'vitest';
import {
  CASH_TABLES,
  SNG_BUY_IN,
  SNG_LEVEL_MS,
  SNG_LEVELS,
  SNG_SEATS,
  pokerActSchema,
  pokerSitOutSchema,
  pokerSitSchema,
  pokerTopUpSchema,
  sngBlinds,
  sngPrizes,
  sngRegisterSchema,
} from './table';

describe('tables et tournois de poker', () => {
  it('tables : cave de 20 à 100 grosses blinds', () => {
    for (const t of CASH_TABLES) {
      expect(t.big).toBe(2 * t.small);
      expect(t.minBuyIn).toBe(20 * t.big);
      expect(t.maxBuyIn).toBe(100 * t.big);
    }
  });

  it('Sit & Go : blinds qui montent toutes les 4 minutes, puis plafonnent', () => {
    expect(sngBlinds(0)).toEqual({ small: 10, big: 20, level: 1 });
    expect(sngBlinds(-5)).toEqual({ small: 10, big: 20, level: 1 });
    expect(sngBlinds(SNG_LEVEL_MS - 1).level).toBe(1);
    expect(sngBlinds(SNG_LEVEL_MS)).toEqual({ small: 15, big: 30, level: 2 });
    const last = SNG_LEVELS.at(-1)!;
    expect(sngBlinds(1e12)).toEqual({ small: last[0], big: last[1], level: SNG_LEVELS.length });
    for (const [s, b] of SNG_LEVELS) expect(b).toBe(2 * s);
  });

  it('Sit & Go : prix (65 % / 35 %) qui redistribuent exactement toutes les inscriptions', () => {
    expect(sngPrizes()).toEqual([1_950, 1_050]);
    for (let n = 2; n <= SNG_SEATS; n++) {
      const [a, b] = sngPrizes(n);
      expect(a! + b!).toBe(n * SNG_BUY_IN);
      expect(a).toBeGreaterThan(b!);
    }
  });

  it('requêtes validées', () => {
    expect(pokerSitSchema.safeParse({ requestId: 'abcdefgh', seat: 5, buyIn: 400 }).success).toBe(
      true,
    );
    expect(pokerSitSchema.safeParse({ requestId: 'abcdefgh', seat: 6, buyIn: 400 }).success).toBe(
      false,
    );
    expect(pokerTopUpSchema.safeParse({ requestId: 'abcdefgh', amount: 0 }).success).toBe(false);
    expect(
      pokerActSchema.safeParse({ hand: 1, step: 0, action: { type: 'raise', to: 40 } }).success,
    ).toBe(true);
    expect(pokerActSchema.safeParse({ hand: 0, step: 0, action: { type: 'fold' } }).success).toBe(
      false,
    );
    expect(sngRegisterSchema.safeParse({ requestId: 'short' }).success).toBe(false);
    expect(pokerSitOutSchema.parse({ sitOut: true })).toEqual({ sitOut: true });
  });
});
