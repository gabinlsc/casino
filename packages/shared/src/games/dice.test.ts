import { describe, expect, it } from 'vitest';
import { Draws, fairDraws } from '../fair';
import {
  DICE_SIDES,
  diceBetSchema,
  diceMultiplier,
  dicePayout,
  diceTarget,
  diceWins,
  playDice,
} from './dice';

const fixed = (v: number) => new Draws(() => v);

describe('dés', () => {
  it('chance de 1 % à 98 %, au centième', () => {
    expect(diceBetSchema.safeParse({ amount: 10, chance: 99 }).success).toBe(false);
    expect(diceBetSchema.safeParse({ amount: 10, chance: 9_801 }).success).toBe(false);
    expect(diceBetSchema.safeParse({ amount: 10, chance: 49.5 }).success).toBe(false);
    expect(diceBetSchema.safeParse({ amount: 0, chance: 5_000 }).success).toBe(false);
    expect(diceBetSchema.parse({ amount: 10, chance: 5_000 }).over).toBe(false);
  });

  it('« moins de » et « plus de » : exactement `chance` tirages gagnants sur 10 000', () => {
    for (const chance of [100, 123, 4_950, 9_800])
      for (const over of [false, true]) {
        let wins = 0;
        for (let r = 0; r < DICE_SIDES; r++) if (diceWins({ chance, over }, r)) wins++;
        expect(wins).toBe(chance);
      }
    expect(diceTarget({ chance: 2_000, over: false })).toBe(2_000);
    expect(diceTarget({ chance: 2_000, over: true })).toBe(8_000);
    expect(diceWins({ chance: 2_000, over: true }, 8_000)).toBe(true);
    expect(diceWins({ chance: 2_000, over: true }, 7_999)).toBe(false);
    expect(diceWins({ chance: 2_000, over: false }, 1_999)).toBe(true);
    expect(diceWins({ chance: 2_000, over: false }, 2_000)).toBe(false);
  });

  it('gains : mise × 99 / chance, arrondi au jeton inférieur', () => {
    expect(diceMultiplier(5_000)).toBe(1.98);
    expect(dicePayout(100, 5_000)).toBe(198);
    expect(dicePayout(10, 100)).toBe(990);
    expect(dicePayout(1, 9_800)).toBe(1); // 1,0102… → 1
    expect(dicePayout(7, 3_333)).toBe(20); // 20,79…
  });

  it('retour au joueur de 99 % (exact avant arrondi, ≥ 98,9 % pour une mise de 1 000)', () => {
    for (let chance = 100; chance <= 9_800; chance += 7) {
      expect((chance / DICE_SIDES) * diceMultiplier(chance)).toBeCloseTo(0.99, 12);
      const rtp = ((chance / DICE_SIDES) * dicePayout(1_000, chance)) / 1_000;
      expect(rtp).toBeLessThanOrEqual(0.99 + 1e-12);
      expect(rtp).toBeGreaterThan(0.989);
    }
  });

  it('tirage : un entier sans biais de 0 à 9 999', () => {
    const bet = diceBetSchema.parse({ amount: 10, chance: 5_000 });
    expect(playDice(bet, fixed(1_234)).outcome).toEqual({ roll: 1_234, win: true });
    expect(playDice(bet, fixed(1_234)).payout).toBe(19);
    expect(playDice({ ...bet, over: true }, fixed(1_234))).toEqual({
      outcome: { roll: 1_234, win: false },
      payout: 0,
    });
    const a = playDice(bet, fairDraws('d'.repeat(64), 'c', 1));
    expect(playDice(bet, fairDraws('d'.repeat(64), 'c', 1))).toEqual(a);
  });
});
