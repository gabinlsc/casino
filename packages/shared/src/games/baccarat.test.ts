import { describe, expect, it } from 'vitest';
import { fairDraws, type Card } from '../fair';
import {
  bacBetSchema,
  bacExactOdds,
  bacPayout,
  bacPlayCards,
  bacRtp,
  bacStake,
  bacTotal,
  bankerDraws,
  playBaccarat,
} from './baccarat';
import { gameById } from './catalog';

const h = (s: string) => s.split(' ') as Card[];
const bet = (b: Record<string, number>) => bacBetSchema.parse(b);

describe('baccarat : tirage', () => {
  it('valeurs et totaux modulo 10', () => {
    expect(bacTotal(h('Kd 9s'))).toBe(9);
    expect(bacTotal(h('7d 8s'))).toBe(5);
    expect(bacTotal(h('As Td Qh'))).toBe(1);
  });

  it('abattage : personne ne tire', () => {
    const o = bacPlayCards(h('8s 9d Kh Th 5c 5d'));
    expect(o.player).toHaveLength(2);
    expect(o.banker).toHaveLength(2);
    expect(o.winner).toBe('banker');
  });

  it('le joueur tire sur 0 à 5, reste sur 6 et 7', () => {
    // Joueur 2 + 3 = 5 → tire ; banque 7 → reste.
    const a = bacPlayCards(h('2s 4d 3h 3c 4c Kd'));
    expect(a.player).toEqual(h('2s 3h 4c'));
    expect(a.banker).toEqual(h('4d 3c'));
    expect(a.winner).toBe('player'); // 9 contre 7
    // Joueur 6 → reste ; banque 5 → tire (le joueur n'a pas tiré : la banque tire sur 0 à 5).
    const b = bacPlayCards(h('3s 2d 3h 3c 4c Kd'));
    expect(b.player).toHaveLength(2);
    expect(b.banker).toEqual(h('2d 3c 4c'));
    expect(b.winner).toBe('banker'); // 9 contre 6
  });

  it('table de la banque après la 3e carte du joueur', () => {
    const expected: Record<number, number[]> = {
      3: [0, 1, 2, 3, 4, 5, 6, 7, 9],
      4: [2, 3, 4, 5, 6, 7],
      5: [4, 5, 6, 7],
      6: [6, 7],
      7: [],
    };
    for (let b = 0; b <= 7; b++)
      for (let p3 = 0; p3 <= 9; p3++) {
        const want = b <= 2 ? true : expected[b]!.includes(p3);
        expect(bankerDraws(b, p3), `banque ${b}, 3e carte ${p3}`).toBe(want);
      }
    expect(bankerDraws(5, null)).toBe(true);
    expect(bankerDraws(6, null)).toBe(false);
  });
});

describe('baccarat : gains', () => {
  const tie = bacPlayCards(h('Ts 9d 9h Kc'));
  const playerWin = bacPlayCards(h('9s 3d Kh 4c'));
  const bankerWin = bacPlayCards(h('3s 9d 4h Kc'));

  it('égalité : mises joueur et banque rendues, égalité 8 pour 1', () => {
    expect(tie.winner).toBe('tie');
    expect(bacPayout(bet({ player: 10, banker: 20, tie: 5 }), tie)).toBe(10 + 20 + 45);
  });

  it('joueur 1 pour 1, banque 0,95 pour 1', () => {
    expect(playerWin.winner).toBe('player');
    expect(bacPayout(bet({ player: 10, banker: 20 }), playerWin)).toBe(20);
    expect(bankerWin.winner).toBe('banker');
    expect(bacPayout(bet({ player: 10, banker: 20 }), bankerWin)).toBe(39);
  });

  it('paires 11 pour 1, sur les deux premières cartes de chaque main', () => {
    const o = bacPlayCards(h('7s 2d 7h 2c Kd Kh'));
    expect(o).toMatchObject({ playerPair: true, bankerPair: true });
    expect(bacPayout(bet({ 'player-pair': 10, 'banker-pair': 10 }), o)).toBe(240);
    expect(bacPayout(bet({ 'player-pair': 10 }), playerWin)).toBe(0);
  });

  it('mises : banque multiple de 20, au moins une mise', () => {
    expect(bacBetSchema.safeParse({ banker: 30 }).success).toBe(false);
    expect(bacBetSchema.safeParse({}).success).toBe(false);
    expect(bacBetSchema.safeParse({ player: -1 }).success).toBe(false);
    expect(bacStake(bet({ player: 10, tie: 5 }))).toBe(15);
  });

  it('tirage équitable reproductible', () => {
    const a = playBaccarat(bet({ player: 10 }), fairDraws('b'.repeat(64), 'c', 3));
    expect(playBaccarat(bet({ player: 10 }), fairDraws('b'.repeat(64), 'c', 3))).toEqual(a);
  });
});

describe('baccarat : retour exact', () => {
  it('probabilités exactes (8 jeux) et retour de chaque mise', () => {
    const o = bacExactOdds();
    expect(o.player + o.banker + o.tie).toBeCloseTo(1, 10);
    expect(o.player).toBeCloseTo(0.446247, 6);
    expect(o.banker).toBeCloseTo(0.458597, 6);
    expect(o.tie).toBeCloseTo(0.095156, 6);
    const r = bacRtp();
    expect(r.banker).toBeCloseTo(0.98942, 5);
    expect(r.player).toBeCloseTo(0.98765, 5);
    expect(r.tie).toBeCloseTo(0.8564, 5);
    expect(r['player-pair']).toBeCloseTo(0.89639, 5);
    // Le catalogue affiche la meilleure mise (banque).
    expect(gameById('baccarat')?.rtp).toBe(Math.round(r.banker * 10_000) / 100);
  });

  it('le calcul exact recoupe la règle de jeu : toutes les suites de valeurs d’un sabot réduit', () => {
    // Sabot de 6 cartes par valeur (60 cartes) : on énumère toutes les suites de 6 valeurs, on joue avec
    // bacPlayCards (la vraie règle) et on compare avec l'énumération récursive à la même composition.
    const ranks = ['T', 'A', '2', '3', '4', '5', '6', '7', '8', '9'];
    const left = new Array<number>(10).fill(6);
    let total = 60;
    const res = { player: 0, banker: 0, tie: 0 };
    const seq: number[] = [];
    const walk = (p: number) => {
      if (seq.length === 6) {
        const o = bacPlayCards(seq.map((v, i) => `${ranks[v]}${'cdhscd'[i]}` as Card));
        res[o.winner] += p;
        return;
      }
      for (let v = 0; v < 10; v++) {
        if (!left[v]) continue;
        const q = (p * left[v]!) / total;
        left[v]!--;
        total--;
        seq.push(v);
        walk(q);
        seq.pop();
        left[v]!++;
        total++;
      }
    };
    walk(1);
    const exact = bacExactOdds(new Array<number>(10).fill(6));
    expect(res.player).toBeCloseTo(exact.player, 10);
    expect(res.banker).toBeCloseTo(exact.banker, 10);
    expect(res.tie).toBeCloseTo(exact.tie, 10);
  }, 60_000);
});
