import { describe, expect, it } from 'vitest';
import { Draws, fairDraws } from '../fair';
import {
  CRASH_MAX,
  crashAct,
  crashActionSchema,
  crashAutoFinish,
  crashBetSchema,
  crashDelay,
  crashEnd,
  crashMultiplierAt,
  crashPayout,
  crashPointFromUniform,
  crashStart,
  crashTimeOf,
  crashView,
  type CrashState,
} from './crash';

const T0 = 1_000_000;
const state = (crash: number, auto: number | null = null): CrashState => ({
  amount: 100,
  auto,
  crash,
  startedAt: T0,
  done: false,
  cashout: null,
});
const at = (m: number) => T0 + crashTimeOf(m);

describe('crash : point de crash', () => {
  it('P(crash ≥ x) = 0,99 / x exactement (u de part et d’autre du seuil)', () => {
    for (const x of [101, 150, 200, 1_000, 10_000, 100_000]) {
      // Seuil exact : crash ≥ x ⇔ u ≥ 1 − 99/x.
      const u = 1 - 99 / x;
      expect(crashPointFromUniform(u + 1e-12)).toBeGreaterThanOrEqual(x);
      expect(crashPointFromUniform(u - 1e-9)).toBeLessThan(x);
    }
    expect(crashPointFromUniform(0)).toBe(99);
    expect(crashPointFromUniform(0.005)).toBe(99); // 99,49… → crash à ×1,00 (affiché)
    expect(crashPointFromUniform(0.5)).toBe(198);
  });

  it('retour de 99 % pour toute cible : simulation exacte par intégration de u', () => {
    // Avec u uniforme, P(c ≥ x) = 99/x : le retour d'une cible x vaut x/100 × 99/x = 0,99.
    for (const x of [101, 133, 250, 777, 5_000, 100_000]) {
      // Estimation empirique sur une grille fine de u (100 000 points régulièrement espacés).
      const N = 100_000;
      let wins = 0;
      for (let i = 0; i < N; i++) if (crashPointFromUniform((i + 0.5) / N) >= x) wins++;
      expect(((wins / N) * x) / 100).toBeCloseTo(0.99, 2);
    }
  });

  it('mise : cible automatique de ×1,01 à ×1 000, ou aucune', () => {
    expect(crashBetSchema.parse({ amount: 5 }).auto).toBeNull();
    expect(crashBetSchema.safeParse({ amount: 5, auto: 100 }).success).toBe(false);
    expect(crashBetSchema.safeParse({ amount: 5, auto: 100_001 }).success).toBe(false);
    expect(crashBetSchema.safeParse({ amount: 5, auto: 1.5 }).success).toBe(false);
    expect(crashActionSchema.safeParse({}).success).toBe(false);
  });
});

describe('crash : courbe', () => {
  it('×2 en 7 s, ×10 en 23 s, plafond ×1 000', () => {
    expect(crashMultiplierAt(0)).toBe(100);
    expect(crashMultiplierAt(-50)).toBe(100);
    expect(crashMultiplierAt(7_000)).toBe(200);
    expect(crashMultiplierAt(23_260)).toBe(1_000);
    expect(crashMultiplierAt(10 ** 7)).toBe(CRASH_MAX);
    for (const m of [101, 150, 999, 12_345, CRASH_MAX]) {
      expect(crashMultiplierAt(crashTimeOf(m))).toBeGreaterThanOrEqual(m);
      expect(crashMultiplierAt(crashTimeOf(m) - 2)).toBeLessThan(m);
    }
  });
});

describe('crash : partie', () => {
  it('encaisser avant le crash : gagné au multiplicateur du serveur', () => {
    const s = state(300);
    crashAct(s, { cashout: true }, at(250));
    expect(s).toMatchObject({ done: true, cashout: 250 });
    expect(crashPayout(s.amount, s.cashout)).toBe(250);
  });

  it('encaisser pile au point de crash : gagné ; juste après : perdu', () => {
    const a = state(300);
    crashAct(a, { cashout: true }, at(300));
    expect(a.cashout).toBe(300);
    const b = state(300);
    crashAct(b, { cashout: true }, at(301));
    expect(b).toMatchObject({ done: true, cashout: null });
  });

  it('trop tôt (avant ×1,01) : refusé ; crash immédiat : perdu', () => {
    expect(() => crashAct(state(500), { cashout: true }, T0 + 10)).toThrow(/trop tôt/);
    const s = state(99);
    crashAct(s, { cashout: true }, T0 + 10);
    expect(s).toMatchObject({ done: true, cashout: null });
    expect(crashView(s, T0 + 10).crash).toBe(100);
  });

  it('cible automatique : gagnée si le crash l’atteint, même encaissée plus tard', () => {
    const s = state(400, 200);
    crashAct(s, { cashout: true }, at(350)); // la cible ×2 est passée : encaissé à ×2
    expect(s.cashout).toBe(200);
    const t = state(150, 200);
    crashAct(t, { cashout: false }, at(160));
    expect(t).toMatchObject({ done: true, cashout: null });
  });

  it('attendre la fin : refusé tant que la courbe monte, délai jusqu’à la fin connue', () => {
    const s = state(300);
    expect(crashEnd(s)).toBe(301);
    expect(() => crashAct(s, { cashout: false }, at(250))).toThrow(/monte encore/);
    expect(crashDelay(s, { cashout: false }, at(250))).toBe(crashTimeOf(301) - crashTimeOf(250));
    expect(crashDelay(s, { cashout: true }, at(250))).toBe(0);
    crashAct(s, { cashout: false }, at(301));
    expect(s).toMatchObject({ done: true, cashout: null });
    expect(crashDelay(s, { cashout: false }, at(400))).toBe(0);
    expect(() => crashAct(s, { cashout: true }, at(400))).toThrow(/terminée/);
  });

  it('plafond ×1 000 : encaissé d’office', () => {
    const s = state(5_000_000);
    crashAct(s, { cashout: false }, T0 + 10 ** 7);
    expect(s.cashout).toBe(CRASH_MAX);
    expect(crashView(s, T0).crash).toBe(CRASH_MAX);
  });

  it('partie abandonnée et vue', () => {
    const s = state(250, 200);
    expect(crashView(s, T0 + 500)).toEqual({
      amount: 100,
      auto: 200,
      elapsed: 500,
      done: false,
      crash: null,
      cashout: null,
    });
    crashAutoFinish(s);
    expect(s.cashout).toBe(200);
    const t = state(250);
    crashAutoFinish(t);
    expect(t.cashout).toBeNull();
    crashAutoFinish(t);
    expect(t.done).toBe(true);
  });

  it('départ : point de crash tiré équitablement', () => {
    const s = crashStart({ amount: 3, auto: null }, fairDraws('a'.repeat(64), 'c', 2), T0);
    expect(s.startedAt).toBe(T0);
    expect(crashStart({ amount: 3, auto: null }, fairDraws('a'.repeat(64), 'c', 2), T0).crash).toBe(
      s.crash,
    );
    expect(crashStart({ amount: 3, auto: 150 }, new Draws(() => 0), T0).crash).toBe(99);
  });
});
