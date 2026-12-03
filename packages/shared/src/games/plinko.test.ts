import { describe, expect, it } from 'vitest';
import { Draws, fairDraws } from '../fair';
import {
  PLINKO_MAX_ROWS,
  PLINKO_MIN_ROWS,
  PLINKO_RISKS,
  PLINKO_TABLES,
  playPlinko,
  plinkoBetSchema,
  plinkoOdds,
  plinkoPayout,
  plinkoRtp,
} from './plinko';
import { gameById } from './catalog';

const ROWS = Array.from(
  { length: PLINKO_MAX_ROWS - PLINKO_MIN_ROWS + 1 },
  (_, i) => i + PLINKO_MIN_ROWS,
);

describe('plinko : tables', () => {
  it('27 tables symétriques, croissantes du centre vers les bords', () => {
    for (const risk of PLINKO_RISKS)
      for (const rows of ROWS) {
        const t = PLINKO_TABLES[risk][rows]!;
        expect(t).toHaveLength(rows + 1);
        expect([...t].reverse()).toEqual(t);
        for (let k = 0; k < rows / 2 - 1; k++) expect(t[k]!).toBeGreaterThan(t[k + 1]!);
        for (const m of t) expect(Number.isInteger(m) && m > 0).toBe(true);
      }
  });

  it('retour exact de chaque table entre 98,98 % et 99 %', () => {
    let min = 1;
    for (const risk of PLINKO_RISKS)
      for (const rows of ROWS) {
        const r = plinkoRtp(rows, risk);
        expect(r, `${risk} ${rows}`).toBeLessThanOrEqual(0.99 + 1e-12);
        expect(r, `${risk} ${rows}`).toBeGreaterThanOrEqual(0.9898);
        min = Math.min(min, r);
      }
    // Le catalogue affiche le plus faible des retours, arrondi au centième inférieur.
    expect(gameById('plinko')?.rtp).toBe(Math.floor(min * 10_000) / 100);
  });

  it('probabilités binomiales exactes', () => {
    const o = plinkoOdds(8);
    expect(o.map((p) => p * 256)).toEqual([1, 8, 28, 56, 70, 56, 28, 8, 1]);
    expect(plinkoOdds(16).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 14);
    expect(plinkoOdds(16)[8]! * 2 ** 16).toBe(12_870);
  });

  it('retour vérifié par simulation du chemin (tirages équitables)', () => {
    // Les chemins sont équiprobables : on les énumère tous pour 10 rangées et on rejoue la vraie règle.
    for (const risk of PLINKO_RISKS) {
      let total = 0;
      for (let mask = 0; mask < 1 << 10; mask++) {
        const bits = Array.from({ length: 10 }, (_, i) => (mask >> i) & 1);
        let i = 0;
        const { payout } = playPlinko(
          { amount: 100_000, rows: 10, risk },
          new Draws(() => bits[i++]!),
        );
        total += payout;
      }
      expect(total / 1024 / 100_000).toBeCloseTo(plinkoRtp(10, risk), 9);
    }
  });
});

describe('plinko : partie', () => {
  it('mise : 8 à 16 rangées, risque connu', () => {
    expect(plinkoBetSchema.safeParse({ amount: 1, rows: 7, risk: 'low' }).success).toBe(false);
    expect(plinkoBetSchema.safeParse({ amount: 1, rows: 17, risk: 'low' }).success).toBe(false);
    expect(plinkoBetSchema.safeParse({ amount: 1, rows: 8, risk: 'max' }).success).toBe(false);
  });

  it('chemin, case, gain arrondi', () => {
    let i = 0;
    const dirs = [1, 1, 0, 1, 0, 0, 1, 1];
    const r = playPlinko({ amount: 10, rows: 8, risk: 'high' }, new Draws(() => dirs[i++]!));
    expect(r.outcome).toEqual({ path: dirs, slot: 5, multiplier: PLINKO_TABLES.high[8]![5] });
    expect(r.payout).toBe(plinkoPayout(10, PLINKO_TABLES.high[8]![5]!));
    expect(plinkoPayout(7, 139)).toBe(9); // 9,73
    expect(plinkoPayout(1, 100_000)).toBe(1_000);
    const a = playPlinko(
      { amount: 5, rows: 16, risk: 'medium' },
      fairDraws('f'.repeat(64), 'c', 1),
    );
    expect(a.outcome.path).toHaveLength(16);
    expect(
      playPlinko({ amount: 5, rows: 16, risk: 'medium' }, fairDraws('f'.repeat(64), 'c', 1)),
    ).toEqual(a);
  });
});
