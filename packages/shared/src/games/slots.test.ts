import { describe, expect, it } from 'vitest';
import { fairDraws, type Draws } from '../fair';
import { gameById } from './catalog';
import {
  COSMOS,
  FRUITS,
  LINES,
  LINE_COUNT,
  OCEAN,
  REELS,
  ROWS,
  SLOT_MACHINES,
  buildStrip,
  evaluateLine,
  playSlots,
  slotBetSchema,
  slotRtp,
  slotStake,
  visibleGrid,
  type SlotMachine,
} from './slots';

/** Tirages imposés : chaque appel à `int(n)` rend la valeur suivante. */
function fixed(values: number[]): Draws {
  let i = 0;
  return {
    int: (n: number) => {
      const v = values[i++ % values.length]!;
      if (v >= n) throw new Error(`tirage ${v} ≥ ${n}`);
      return v;
    },
  } as unknown as Draws;
}

/** Petite machine de test : bandes courtes pour une vérification exhaustive de toutes les positions d'arrêt. */
const TINY: SlotMachine = {
  id: 'tiny',
  symbols: [
    { id: 'a', name: 'A', pays: [2, 5, 20] },
    { id: 'b', name: 'B', pays: [3, 8, 30] },
    { id: 'w', name: 'Joker', pays: [10, 40, 100], wild: true },
    { id: 's', name: 'Bonus', pays: [0, 0, 0], scatter: true },
  ],
  reels: [
    ['a', 'b', 'w', 'a', 's', 'b'],
    ['b', 'a', 's', 'w', 'a', 'b', 'a'],
    ['a', 'w', 'b', 's', 'a'],
    ['b', 'a', 'a', 's', 'w', 'b'],
    ['a', 's', 'b', 'w', 'a'],
  ],
  lines: LINES,
  scatterPays: [2, 10, 50],
  wildMultiplier: 2,
};

describe('machines à sous', () => {
  it('3 machines, 5 rouleaux, 20 lignes distinctes et valides', () => {
    expect(Object.keys(SLOT_MACHINES)).toEqual(['slots-fruits', 'slots-ocean', 'slots-space']);
    expect(LINE_COUNT).toBe(20);
    expect(new Set(LINES.map((l) => l.join(''))).size).toBe(20);
    for (const l of LINES) {
      expect(l).toHaveLength(REELS);
      expect(l.every((r) => r >= 0 && r < ROWS)).toBe(true);
    }
    for (const m of Object.values(SLOT_MACHINES)) {
      expect(m.reels).toHaveLength(REELS);
      const ids = new Set(m.symbols.map((s) => s.id));
      expect(m.symbols.filter((s) => s.scatter)).toHaveLength(1);
      expect(m.symbols.filter((s) => s.wild)).toHaveLength(1);
      for (const strip of m.reels) expect(strip.every((id) => ids.has(id))).toBe(true);
    }
  });

  it('retour au joueur EXACT entre 95,5 % et 96,5 % pour chaque machine', () => {
    const rtp = Object.fromEntries(
      Object.values(SLOT_MACHINES).map((m) => [m.id, slotRtp(m).total]),
    );
    for (const v of Object.values(rtp)) {
      expect(v).toBeGreaterThan(0.955);
      expect(v).toBeLessThan(0.965);
    }
    // Valeurs publiées (catalogue et page des règles), arrondies au centième de point.
    expect(rtp['slots-fruits']).toBeCloseTo(0.96, 3);
    expect(rtp['slots-ocean']).toBeCloseTo(0.9601, 3);
    expect(rtp['slots-space']).toBeCloseTo(0.9599, 3);
    for (const [id, v] of Object.entries(rtp))
      expect(gameById(id)?.rtp, id).toBe(Math.round(v * 10_000) / 100);
    // Les tours gratuits pèsent dans l'Océan, pas ailleurs.
    expect(slotRtp(OCEAN).freeSpins).toBeGreaterThan(0.05);
    expect(slotRtp(FRUITS).freeSpins).toBe(0);
  });

  it('calcul exact = moyenne sur TOUTES les positions d’arrêt (petite machine, recherche exhaustive)', () => {
    const lens = TINY.reels.map((r) => r.length);
    const total = lens.reduce((a, b) => a * b, 1);
    let sum = 0;
    let triggers = 0;
    const stops = [0, 0, 0, 0, 0];
    for (let k = 0; k < total; k++) {
      let x = k;
      for (let i = 0; i < REELS; i++) {
        stops[i] = x % lens[i]!;
        x = Math.floor(x / lens[i]!);
      }
      const { outcome, payout } = playSlots(TINY, { lineBet: 1 }, fixed([...stops]));
      sum += payout;
      if (outcome.spins[0]!.scatters >= 3) triggers++;
    }
    const exact = slotRtp(TINY);
    expect(sum / total / LINE_COUNT).toBeCloseTo(exact.total, 12);
    expect(triggers / total).toBeCloseTo(exact.hitTrigger, 12);
    // Avec tours gratuits : espérance = base × (1 + p(déclenchement) × tours × multiplicateur).
    const withFs = slotRtp({ ...TINY, freeSpins: { count: 3, multiplier: 2 } });
    expect(withFs.total).toBeCloseTo(exact.total * (1 + exact.hitTrigger * 6), 12);
  });

  it('les bonus sont espacés : au plus un visible par rouleau', () => {
    for (const m of Object.values(SLOT_MACHINES)) {
      const s = m.symbols.find((x) => x.scatter)!.id;
      for (const strip of m.reels)
        for (let pos = 0; pos < strip.length; pos++)
          expect(
            visibleGrid({ ...m, reels: [strip] }, [pos])[0]!.filter((id) => id === s).length,
          ).toBeLessThanOrEqual(1);
    }
  });

  it('bandes : chaque symbole dans la bonne quantité', () => {
    const strip = buildStrip({ x: 5, y: 3, z: 1 });
    expect(strip).toHaveLength(9);
    expect(strip.filter((s) => s === 'x')).toHaveLength(5);
    expect(strip.filter((s) => s === 'z')).toHaveLength(1);
  });

  it('lignes : alignements, joker, bonus, multiplicateur', () => {
    const f = (ids: string) => evaluateLine(FRUITS, ids.split(' '));
    expect(f('cerise cerise cerise pomme raisin')).toEqual({ pay: 4, count: 3, symbol: 'cerise' });
    expect(f('cerise cerise cerise cerise cerise')).toMatchObject({ pay: 40, count: 5 });
    expect(f('cerise cerise pomme cerise cerise').pay).toBe(0);
    // Pas d'alignement s'il ne part pas du premier rouleau.
    expect(f('pomme cerise cerise cerise cerise').pay).toBe(0);
    // Le joker complète l'alignement…
    expect(f('etoile cerise etoile cerise pomme')).toMatchObject({ pay: 10, count: 4 });
    // …mais un alignement de jokers seuls paie plus.
    expect(f('etoile etoile etoile cerise pomme')).toMatchObject({ pay: 50, symbol: 'etoile' });
    expect(f('etoile etoile etoile etoile etoile')).toMatchObject({ pay: 1000, count: 5 });
    // Le joker ne remplace pas le bonus, le bonus coupe l'alignement.
    expect(f('diamant diamant diamant cerise cerise').pay).toBe(0);
    expect(f('etoile etoile diamant cerise cerise').pay).toBe(0);
    expect(f('cerise cerise diamant cerise cerise').pay).toBe(0);
    // Cosmos : chaque joker d'une ligne gagnante double le gain.
    const c = (ids: string) => evaluateLine(COSMOS, ids.split(' '));
    expect(c('fusee trou-noir fusee lune lune')).toMatchObject({ pay: 36, count: 3 });
    expect(c('trou-noir fusee trou-noir fusee lune')).toMatchObject({ pay: 300, count: 4 });
    expect(c('lune lune lune lune lune')).toMatchObject({ pay: 30, count: 5 });
  });

  it('un tour : grille, gains par ligne, bonus payés sur la mise totale', () => {
    // Arrêts choisis pour faire apparaître le bonus sur trois rouleaux.
    const scatterStops = TINY.reels.map((strip) => strip.indexOf('s'));
    const { outcome, payout } = playSlots(TINY, { lineBet: 5 }, fixed(scatterStops));
    const spin = outcome.spins[0]!;
    expect(spin.grid.map((col) => col[0])).toEqual(['s', 's', 's', 's', 's']);
    expect(spin.scatters).toBe(5);
    expect(spin.scatterWin).toBe(50 * 5 * 20);
    expect(payout).toBe(spin.win);
    expect(spin.win).toBe(spin.scatterWin + spin.lineWins.reduce((s, w) => s + w.amount, 0));
    for (const w of spin.lineWins) {
      const ids = LINES[w.line]!.map((row, reel) => spin.grid[reel]![row]!);
      expect(w.amount).toBe(evaluateLine(TINY, ids).pay * 5);
    }
    expect(outcome.freeSpins).toBe(0);
  });

  it('tours gratuits : 3 bonus déclenchent 10 tours ×2, sans redéclenchement', () => {
    const scatter = OCEAN.reels.map((strip) => strip.indexOf('bouee'));
    // Le premier tour et TOUS les tours gratuits tombent sur les bonus.
    const { outcome, payout } = playSlots(OCEAN, { lineBet: 2 }, fixed(scatter));
    expect(outcome.freeSpins).toBe(10);
    expect(outcome.spins).toHaveLength(11);
    const base = outcome.spins[0]!.win;
    for (const s of outcome.spins.slice(1)) expect(s.win).toBe(base * 2);
    expect(payout).toBe(base * 21);
    // Aucun déclenchement sans bonus.
    const none = playSlots(FRUITS, { lineBet: 1 }, fixed([0, 0, 0, 0, 0]));
    expect(none.outcome.freeSpins).toBe(0);
  });

  it('tirage équitable reproductible, mise et validation', () => {
    const a = playSlots(COSMOS, { lineBet: 3 }, fairDraws('s'.repeat(64), 'c', 7));
    const b = playSlots(COSMOS, { lineBet: 3 }, fairDraws('s'.repeat(64), 'c', 7));
    expect(a).toEqual(b);
    expect(slotStake({ lineBet: 3 })).toBe(60);
    expect(slotBetSchema.safeParse({ lineBet: 0 }).success).toBe(false);
    expect(slotBetSchema.safeParse({ lineBet: 1.5 }).success).toBe(false);
    expect(slotBetSchema.safeParse({ lineBet: 1001 }).success).toBe(false);
    expect(slotBetSchema.parse({ lineBet: 50 })).toEqual({ lineBet: 50 });
  });
});
