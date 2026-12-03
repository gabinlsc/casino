import { describe, expect, it } from 'vitest';
import { Draws, fairDraws } from '../fair';
import {
  choose,
  minesAct,
  minesActionSchema,
  minesAutoFinish,
  minesBetSchema,
  minesMultiplier,
  minesPayoutFor,
  minesSettle,
  minesStart,
  minesView,
  type MinesState,
} from './mines';

const state = (layout: number[], amount = 100): MinesState => ({
  amount,
  layout,
  revealed: [],
  actions: 0,
  done: false,
  hit: null,
});

describe('mines : gains', () => {
  it('coefficients binomiaux exacts', () => {
    expect(choose(25, 12)).toBe(5_200_300);
    expect(choose(25, 0)).toBe(1);
    expect(choose(3, 5)).toBe(0);
  });

  it('chaque point d’encaissement rapporte 99 % (toutes mines, toutes cases)', () => {
    for (let m = 1; m <= 24; m++)
      for (let k = 1; k <= 25 - m; k++) {
        const pSurvive = choose(25 - m, k) / choose(25, k);
        expect(pSurvive * minesMultiplier(m, k)).toBeCloseTo(0.99, 12);
        // Gain entier ≤ gain exact, à moins d'un jeton près.
        const exact = 1_000 * minesMultiplier(m, k);
        const pay = minesPayoutFor(1_000, m, k);
        expect(pay).toBeLessThanOrEqual(exact + 1e-6);
        expect(pay).toBeGreaterThan(exact - 1 - 1e-6);
      }
  });

  it('exemples : 3 mines, 1 case ×1,125 ; 24 mines, 1 case ×24,75', () => {
    expect(minesMultiplier(3, 1)).toBeCloseTo(1.125, 10);
    expect(minesPayoutFor(100, 24, 1)).toBe(2_475);
    expect(minesPayoutFor(100, 3, 0)).toBe(0);
  });

  it('stratégie quelconque : retour exact 99 % par énumération (4 mines, s’arrêter selon la case)', () => {
    // Stratégie biscornue : découvrir 0, 1, 2… et s'arrêter dès qu'on a 3 cases si la case 1 était sûre, 5 sinon.
    // Énumération de toutes les grilles de 4 mines parmi 25 (12 650), toutes équiprobables.
    let total = 0;
    let count = 0;
    const pick = (start: number, acc: number[]) => {
      if (acc.length === 4) {
        const s = state([...acc], 1_000_000);
        let t = 0;
        for (;;) {
          if (s.done) break;
          const stopAt = s.layout.includes(1) ? 5 : 3;
          if (s.revealed.length >= stopAt) minesAct(s, { cashout: true });
          else minesAct(s, { reveal: t++ });
        }
        total += s.hit === null ? 1_000_000 * minesMultiplier(4, s.revealed.length) : 0;
        count++;
        return;
      }
      for (let i = start; i < 25; i++) pick(i + 1, [...acc, i]);
    };
    pick(0, []);
    expect(count).toBe(12_650);
    expect(total / count / 1_000_000).toBeCloseTo(0.99, 12);
  });
});

describe('mines : partie', () => {
  it('mise et actions', () => {
    expect(minesBetSchema.safeParse({ amount: 1, mines: 0 }).success).toBe(false);
    expect(minesBetSchema.safeParse({ amount: 1, mines: 25 }).success).toBe(false);
    expect(minesActionSchema.safeParse({ reveal: 25 }).success).toBe(false);
    expect(minesActionSchema.safeParse({ cashout: false }).success).toBe(false);
  });

  it('découvrir, encaisser ; une mine fait tout perdre', () => {
    const s = state([3, 7, 20]);
    expect(() => minesAct(s, { cashout: true })).toThrow(/au moins une case/);
    minesAct(s, { reveal: 0 });
    minesAct(s, { reveal: 1 });
    expect(() => minesAct(s, { reveal: 1 })).toThrow(/déjà/);
    expect(minesView(s)).toMatchObject({ revealed: [0, 1], layout: null, done: false });
    minesAct(s, { cashout: true });
    expect(s).toMatchObject({ done: true, actions: 3 });
    expect(minesSettle(s)).toBe(minesPayoutFor(100, 3, 2));
    expect(minesView(s).layout).toEqual([3, 7, 20]);
    expect(() => minesAct(s, { reveal: 2 })).toThrow(/terminée/);

    const t = state([3, 7, 20]);
    minesAct(t, { reveal: 0 });
    minesAct(t, { reveal: 7 });
    expect(t).toMatchObject({ done: true, hit: 7 });
    expect(minesSettle(t)).toBe(0);
  });

  it('toutes les cases sûres : encaissé d’office', () => {
    const s = state(Array.from({ length: 24 }, (_, i) => i + 1));
    minesAct(s, { reveal: 0 });
    expect(s.done).toBe(true);
    expect(minesSettle(s)).toBe(2_475);
    expect(minesView(s).next).toBeNull();
  });

  it('abandon : encaissé, ou mise rendue sans aucune case', () => {
    const s = state([5]);
    minesAutoFinish(s);
    expect(minesSettle(s)).toBe(100);
    const t = state([5]);
    minesAct(t, { reveal: 0 });
    minesAutoFinish(t);
    minesAutoFinish(t);
    expect(minesSettle(t)).toBe(minesPayoutFor(100, 1, 1));
  });

  it('placement équitable : un mélange complet des 25 cases', () => {
    const a = minesStart({ amount: 1, mines: 5 }, fairDraws('9'.repeat(64), 'c', 3));
    expect(a.layout).toHaveLength(5);
    expect(new Set(a.layout).size).toBe(5);
    expect(minesStart({ amount: 1, mines: 5 }, fairDraws('9'.repeat(64), 'c', 3))).toEqual(a);
    // Tirage constant : Fisher-Yates échange toujours avec la case 0.
    expect(minesStart({ amount: 1, mines: 1 }, new Draws(() => 0)).layout).toHaveLength(1);
  });
});
