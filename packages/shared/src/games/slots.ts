import { z } from 'zod';
import type { Draws } from '../fair';

/**
 * Machines à sous 5 rouleaux × 3 rangées, 20 lignes fixes. Chaque rouleau est une bande de symboles ; le tirage
 * choisit une position d'arrêt par rouleau (uniforme), les 3 symboles visibles sont les suivants sur la bande.
 *
 * Gains de ligne : de gauche à droite, au moins 3 symboles identiques consécutifs depuis le premier rouleau ; le
 * joker remplace tout sauf le bonus. Bonus (scatter) : payé n'importe où selon leur nombre, en multiple de la mise
 * totale ; 3 bonus ou plus peuvent déclencher des tours gratuits (sans redéclenchement).
 *
 * Retour au joueur EXACT (voir `slotRtp`) : les 5 symboles d'une ligne sont indépendants d'un rouleau à l'autre et
 * chacun suit la fréquence de sa bande, quelle que soit la rangée. Toutes les lignes ont donc la même espérance,
 * calculée sur les combinaisons de symboles ; le nombre de bonus visibles se calcule rouleau par rouleau.
 */

export const REELS = 5;
export const ROWS = 3;

export interface SlotSymbol {
  id: string;
  name: string;
  /** Gain pour 3, 4, 5 symboles alignés, en multiples de la mise par ligne. */
  pays: readonly [number, number, number];
  wild?: boolean;
  scatter?: boolean;
}

export interface SlotMachine {
  id: string;
  symbols: readonly SlotSymbol[];
  /** Bandes des 5 rouleaux (identifiants de symboles). */
  reels: readonly (readonly string[])[];
  /** Lignes : rangée (0 à 2) utilisée sur chaque rouleau. */
  lines: readonly (readonly number[])[];
  /** Gain des bonus selon leur nombre (3, 4, 5), en multiples de la mise TOTALE. */
  scatterPays: readonly [number, number, number];
  /** Tours gratuits pour 3 bonus ou plus, gains multipliés. */
  freeSpins?: { count: number; multiplier: number };
  /** Chaque joker d'une ligne gagnante multiplie son gain (×2, ×4…). */
  wildMultiplier?: number;
}

/** Les 20 lignes, communes aux trois machines. */
export const LINES: readonly (readonly number[])[] = [
  [1, 1, 1, 1, 1],
  [0, 0, 0, 0, 0],
  [2, 2, 2, 2, 2],
  [0, 1, 2, 1, 0],
  [2, 1, 0, 1, 2],
  [0, 0, 1, 2, 2],
  [2, 2, 1, 0, 0],
  [1, 0, 0, 0, 1],
  [1, 2, 2, 2, 1],
  [1, 0, 1, 2, 1],
  [1, 2, 1, 0, 1],
  [0, 1, 0, 1, 0],
  [2, 1, 2, 1, 2],
  [0, 1, 1, 1, 0],
  [2, 1, 1, 1, 2],
  [1, 1, 0, 1, 1],
  [1, 1, 2, 1, 1],
  [0, 2, 0, 2, 0],
  [2, 0, 2, 0, 2],
  [0, 2, 2, 2, 0],
];
export const LINE_COUNT = LINES.length;

/** Construit une bande à partir du nombre de chaque symbole, répartis régulièrement (bonus espacés). */
export function buildStrip(counts: Readonly<Record<string, number>>): string[] {
  const len = Object.values(counts).reduce((s, n) => s + n, 0);
  const slots: { pos: number; id: string }[] = [];
  for (const [id, n] of Object.entries(counts))
    for (let k = 0; k < n; k++) slots.push({ pos: (k + 0.5) * (len / n) + id.length * 1e-3, id });
  return slots.sort((a, b) => a.pos - b.pos).map((s) => s.id);
}

// ---------- Les trois machines ----------

const sym = (
  id: string,
  name: string,
  pays: [number, number, number],
  extra: Partial<SlotSymbol> = {},
): SlotSymbol => ({ id, name, pays, ...extra });

/** Les 5 rouleaux d'une machine, identiques, d'après le nombre de chaque symbole (réglé pour un retour ≈ 96 %). */
const fiveReels = (counts: Record<string, number>) =>
  Array.from({ length: REELS }, () => buildStrip(counts));

export const FRUITS: SlotMachine = {
  id: 'slots-fruits',
  symbols: [
    sym('cerise', 'Cerise', [4, 10, 40]),
    sym('citron', 'Citron', [5, 15, 50]),
    sym('raisin', 'Raisin', [8, 25, 100]),
    sym('pomme', 'Pomme', [10, 40, 150]),
    sym('cloche', 'Cloche', [20, 80, 300]),
    sym('trefle', 'Trèfle', [40, 150, 750]),
    sym('etoile', 'Étoile (joker)', [50, 250, 1000], { wild: true }),
    sym('diamant', 'Diamant (bonus)', [0, 0, 0], { scatter: true }),
  ],
  reels: fiveReels({
    cerise: 7,
    citron: 9,
    raisin: 7,
    pomme: 6,
    cloche: 4,
    trefle: 3,
    etoile: 2,
    diamant: 1,
  }),
  lines: LINES,
  scatterPays: [2, 10, 50],
};

export const OCEAN: SlotMachine = {
  id: 'slots-ocean',
  symbols: [
    sym('coquillage', 'Coquillage', [4, 10, 40]),
    sym('poisson', 'Poisson', [5, 15, 50]),
    sym('ancre', 'Ancre', [8, 25, 100]),
    sym('vague', 'Vague', [10, 40, 150]),
    sym('crevette', 'Crevette', [20, 80, 300]),
    sym('tresor', 'Trésor', [40, 150, 750]),
    sym('perle', 'Perle (joker)', [50, 250, 1000], { wild: true }),
    sym('bouee', 'Bouée (bonus)', [0, 0, 0], { scatter: true }),
  ],
  reels: fiveReels({
    coquillage: 11,
    poisson: 9,
    ancre: 7,
    vague: 6,
    crevette: 3,
    tresor: 2,
    perle: 2,
    bouee: 1,
  }),
  lines: LINES,
  scatterPays: [1, 5, 25],
  freeSpins: { count: 10, multiplier: 2 },
};

export const COSMOS: SlotMachine = {
  id: 'slots-space',
  symbols: [
    sym('lune', 'Lune', [3, 10, 30]),
    sym('soleil', 'Soleil', [5, 15, 50]),
    sym('satellite', 'Satellite', [7, 20, 80]),
    sym('planete', 'Planète', [10, 40, 160]),
    sym('fusee', 'Fusée', [18, 75, 375]),
    sym('trou-noir', 'Trou noir (joker ×2)', [50, 250, 1500], { wild: true }),
    sym('galaxie', 'Galaxie (bonus)', [0, 0, 0], { scatter: true }),
  ],
  reels: fiveReels({
    lune: 13,
    soleil: 11,
    satellite: 8,
    planete: 6,
    fusee: 4,
    'trou-noir': 1,
    galaxie: 1,
  }),
  lines: LINES,
  scatterPays: [2, 10, 100],
  wildMultiplier: 2,
};

export const SLOT_MACHINES: Readonly<Record<string, SlotMachine>> = {
  [FRUITS.id]: FRUITS,
  [OCEAN.id]: OCEAN,
  [COSMOS.id]: COSMOS,
};

// ---------- Évaluation ----------

const symbolOf = (m: SlotMachine, id: string) => m.symbols.find((s) => s.id === id)!;

/** Gain d'une ligne (en multiples de la mise par ligne) et longueur de l'alignement. */
export function evaluateLine(
  m: SlotMachine,
  ids: readonly string[],
): { pay: number; count: number; symbol: string | null } {
  const syms = ids.map((id) => symbolOf(m, id));
  const run = (target: SlotSymbol | null) => {
    let n = 0;
    while (n < syms.length) {
      const s = syms[n]!;
      if (s.scatter) break;
      if (s.wild || (target && s.id === target.id)) n++;
      else break;
    }
    return n;
  };
  // Alignement de jokers seuls.
  const wild = syms.find((s) => s.wild);
  let best = { pay: 0, count: 0, symbol: null as string | null };
  const wildRun = wild ? run(null) : 0;
  if (wild && wildRun >= 3)
    best = { pay: wild.pays[wildRun - 3]!, count: wildRun, symbol: wild.id };
  const target = syms.find((s) => !s.wild);
  if (target && !target.scatter) {
    const n = run(target);
    if (n >= 3) {
      let pay = target.pays[n - 3]!;
      if (m.wildMultiplier) {
        const wilds = syms.slice(0, n).filter((s) => s.wild).length;
        pay *= m.wildMultiplier ** wilds;
      }
      if (pay > best.pay) best = { pay, count: n, symbol: target.id };
    }
  }
  return best;
}

/** Symboles visibles : grille[rouleau][rangée]. */
export function visibleGrid(m: SlotMachine, stops: readonly number[]): string[][] {
  return m.reels.map((strip, i) =>
    Array.from({ length: ROWS }, (_, r) => strip[(stops[i]! + r) % strip.length]!),
  );
}

export interface SlotLineWin {
  line: number;
  symbol: string;
  count: number;
  amount: number;
}

export interface SlotSpin {
  stops: number[];
  grid: string[][];
  lineWins: SlotLineWin[];
  scatters: number;
  scatterWin: number;
  /** Total du tour (multiplicateur des tours gratuits compris). */
  win: number;
}

export interface SlotOutcome {
  spins: SlotSpin[];
  /** Nombre de tours gratuits gagnés (0 si aucun). */
  freeSpins: number;
}

export const slotBetSchema = z.object({ lineBet: z.number().int().min(1).max(1_000) });
export type SlotBet = z.infer<typeof slotBetSchema>;
export const slotStake = (bet: SlotBet): number => bet.lineBet * LINE_COUNT;

function oneSpin(m: SlotMachine, lineBet: number, d: Draws, multiplier: number): SlotSpin {
  const stops = m.reels.map((strip) => d.int(strip.length));
  const grid = visibleGrid(m, stops);
  const lineWins: SlotLineWin[] = [];
  m.lines.forEach((rows, line) => {
    const r = evaluateLine(
      m,
      rows.map((row, reel) => grid[reel]![row]!),
    );
    if (r.pay > 0)
      lineWins.push({
        line,
        symbol: r.symbol!,
        count: r.count,
        amount: r.pay * lineBet * multiplier,
      });
  });
  const scatter = m.symbols.find((s) => s.scatter)!;
  const scatters = grid.flat().filter((id) => id === scatter.id).length;
  const scatterWin =
    scatters >= 3
      ? m.scatterPays[Math.min(scatters, 5) - 3]! * lineBet * LINE_COUNT * multiplier
      : 0;
  const win = lineWins.reduce((s, w) => s + w.amount, 0) + scatterWin;
  return { stops, grid, lineWins, scatters, scatterWin, win };
}

/** Un tour payant, suivi des éventuels tours gratuits (sans redéclenchement). */
export function playSlots(
  m: SlotMachine,
  bet: SlotBet,
  d: Draws,
): { outcome: SlotOutcome; payout: number } {
  const first = oneSpin(m, bet.lineBet, d, 1);
  const spins = [first];
  let free = 0;
  if (m.freeSpins && first.scatters >= 3) {
    free = m.freeSpins.count;
    for (let i = 0; i < free; i++) spins.push(oneSpin(m, bet.lineBet, d, m.freeSpins.multiplier));
  }
  return { outcome: { spins, freeSpins: free }, payout: spins.reduce((s, x) => s + x.win, 0) };
}

// ---------- Retour au joueur exact ----------

/**
 * Retour théorique exact (fraction de la mise totale) : espérance d'une ligne × 20 lignes / 20, plus les bonus,
 * plus la valeur des tours gratuits.
 */
export function slotRtp(m: SlotMachine): {
  lines: number;
  scatter: number;
  freeSpins: number;
  total: number;
  hitTrigger: number;
} {
  // Fréquence de chaque symbole sur chaque rouleau.
  const freq = m.reels.map((strip) => {
    const f = new Map<string, number>();
    for (const id of strip) f.set(id, (f.get(id) ?? 0) + 1 / strip.length);
    return [...f];
  });
  let lineEv = 0;
  const walk = (reel: number, ids: string[], p: number) => {
    if (reel === REELS) {
      lineEv += p * evaluateLine(m, ids).pay;
      return;
    }
    for (const [id, q] of freq[reel]!) walk(reel + 1, [...ids, id], p * q);
  };
  walk(0, [], 1);
  // Bonus visibles par rouleau (fenêtre de 3 positions consécutives).
  const scatter = m.symbols.find((s) => s.scatter)!.id;
  let dist = [1];
  for (const strip of m.reels) {
    const per: number[] = [];
    for (let pos = 0; pos < strip.length; pos++) {
      let k = 0;
      for (let r = 0; r < ROWS; r++) if (strip[(pos + r) % strip.length] === scatter) k++;
      per[k] = (per[k] ?? 0) + 1 / strip.length;
    }
    const next: number[] = [];
    dist.forEach((a, i) =>
      per.forEach((b, j) => (next[i + j] = (next[i + j] ?? 0) + a * (b ?? 0))),
    );
    dist = next;
  }
  let scatterEv = 0;
  let hitTrigger = 0;
  dist.forEach((p, k) => {
    if (k >= 3) {
      scatterEv += p * m.scatterPays[Math.min(k, 5) - 3]!;
      hitTrigger += p;
    }
  });
  // lineEv est en mises par ligne pour UNE ligne : 20 lignes × lineEv / mise totale (20 mises par ligne) = lineEv.
  const base = lineEv + scatterEv;
  const fs = m.freeSpins ? hitTrigger * m.freeSpins.count * m.freeSpins.multiplier * base : 0;
  return { lines: lineEv, scatter: scatterEv, freeSpins: fs, total: base + fs, hitTrigger };
}
