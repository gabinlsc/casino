import { describe, expect, it } from 'vitest';
import { fairDraws, shuffledShoe, type Card } from '../fair';
import {
  BJL_SEATS,
  bjlAct,
  bjlDeal,
  bjlLegal,
  bjlPayout,
  bjlRoundView,
  bjlStaked,
  liveBjSitSchema,
  type BjlRound,
} from './blackjack-live';
import { BjIllegal, bjAct, bjDealFromShoe, bjLegal, bjPayout, bjStaked } from './blackjack';

const h = (s: string) => s.split(' ') as Card[];
const filler = h('2c 3c 4c 5c 6c 7c 8c 9c Tc Jc Qc Kc Ac').concat(h('2d 3d 4d 5d 6d 7d 8d 9d'));
const shoe = (s: string) => [...h(s), ...filler, ...filler];
const seat = (name: string, amount = 10) => ({ name, amount, training: false });
const seats = (...xs: (ReturnType<typeof seat> | null)[]) =>
  Array.from({ length: BJL_SEATS }, (_, i) => xs[i] ?? null);

/** Petit générateur pseudo-aléatoire reproductible. */
function rng(seed: number) {
  let x = seed;
  return () => {
    x = (x * 1103515245 + 12345) % 2 ** 31;
    return x / 2 ** 31;
  };
}

describe('blackjack en direct : donne et tours', () => {
  it('distribution dans l’ordre du sabot : une carte par place, banque, une carte par place, carte cachée', () => {
    // Places 0 et 3 occupées.
    const r = bjlDeal(seats(seat('A'), null, null, seat('B')), shoe('5h 6h 7h 8h 9h Th'));
    expect(r.seats[0]!.hands[0]!.cards).toEqual(h('5h 8h'));
    expect(r.seats[3]!.hands[0]!.cards).toEqual(h('6h 9h'));
    expect(r.dealer).toEqual(h('7h Th'));
    expect(r.turn).toBe(0);
    expect(bjlLegal(r, 0)).toEqual(['hit', 'stand', 'double']);
    expect(bjlLegal(r, 3)).toEqual([]);
    expect(() => bjlAct(r, 3, 'hit')).toThrow(BjIllegal);
  });

  it('chacun son tour : rester passe la main à la place suivante, puis la banque joue', () => {
    // A : 5 8 (13) ; B : 6 9 (15) ; banque 7 T (17).
    const r = bjlDeal(seats(seat('A'), seat('B')), shoe('5h 6h 7h 8h 9h Th 4s'));
    bjlAct(r, 0, 'hit'); // 13 + 4 = 17
    expect(r.turn).toBe(0);
    bjlAct(r, 0, 'stand');
    expect(r.turn).toBe(1);
    bjlAct(r, 1, 'stand');
    expect(r.phase).toBe('done');
    expect(r.seats[0]!.hands[0]!.result).toBe('push');
    expect(r.seats[1]!.hands[0]!.result).toBe('lose');
    expect(bjlPayout(r.seats[0]!)).toBe(10);
  });

  it('banque avec une figure et un blackjack : la manche s’arrête, les blackjacks des joueurs sont rendus', () => {
    const r = bjlDeal(seats(seat('A'), seat('B')), shoe('As 9s Kh Kd 5s Ah'));
    expect(r.phase).toBe('done');
    expect(r.seats[0]!.hands[0]!.result).toBe('push'); // A K
    expect(r.seats[1]!.hands[0]!.result).toBe('lose');
    expect(r.dealer).toHaveLength(2);
  });

  it('blackjack d’un joueur : payé 3 pour 2, sa place est passée ; la banque ne tire pas pour lui seul', () => {
    const r = bjlDeal(seats(seat('A'), seat('B')), shoe('As 9s 6h Kd 9d Th 2c'));
    // A : A K (blackjack) ; B : 9 9 ; banque 6 T.
    expect(r.turn).toBe(1);
    bjlAct(r, 1, 'stand');
    expect(r.dealer).toEqual(h('6h Th 2c')); // 16 → tire
    expect(r.seats[0]!.hands[0]).toMatchObject({ result: 'blackjack', payout: 25 });
    const solo = bjlDeal(seats(seat('A')), shoe('As 6h Kd Th 2c'));
    expect(solo.phase).toBe('done');
    expect(solo.dealer).toHaveLength(2);
  });

  it('séparer et doubler : mises supplémentaires comptées', () => {
    const r = bjlDeal(seats(seat('A')), shoe('8s 6h 8d Th 3c 2c 9c'));
    bjlAct(r, 0, 'split'); // 8 3 / 8 2
    bjlAct(r, 0, 'double'); // 8 3 9 = 20
    expect(r.seats[0]!.active).toBe(1);
    bjlAct(r, 0, 'stand');
    expect(bjlStaked(r.seats[0]!)).toBe(30);
    expect(r.phase).toBe('done');
  });

  it('vue publique : carte cachée masquée tant que la manche dure, décisions de la place active', () => {
    const r = bjlDeal(seats(seat('A')), shoe('5h 7h 8h Th'));
    const v = bjlRoundView(r);
    expect(v.dealer).toEqual(['7h', null]);
    expect(v.dealerTotal).toBeNull();
    expect(v.legal).toEqual(['hit', 'stand', 'double']);
    expect(JSON.stringify(v)).not.toContain('Th');
  });

  it('mise paire, place 0 à 4', () => {
    const ok = { requestId: 'x'.repeat(8), round: 1, seat: 4, amount: 10 };
    expect(liveBjSitSchema.safeParse(ok).success).toBe(true);
    expect(liveBjSitSchema.safeParse({ ...ok, amount: 11 }).success).toBe(false);
    expect(liveBjSitSchema.safeParse({ ...ok, seat: 5 }).success).toBe(false);
  });
});

describe('blackjack en direct : mêmes règles que le blackjack seul', () => {
  it('une place seule joue exactement comme le blackjack seul (assurance refusée), sur 3 000 donnes', () => {
    const rand = rng(7);
    for (let i = 0; i < 3_000; i++) {
      const cards = shuffledShoe(fairDraws('a'.repeat(64), 'eq', i), 6);
      const live = bjlDeal(seats(seat('A', 20)), [...cards]);
      const solo = bjDealFromShoe({ amount: 20 }, [...cards]);
      if (solo.phase === 'insurance') bjAct(solo, 'no-insure');
      while (solo.phase !== 'done') {
        const acts = bjLegal(solo);
        const a = acts[Math.floor(rand() * acts.length)]!;
        expect(bjlLegal(live, 0)).toEqual(acts);
        bjAct(solo, a);
        bjlAct(live, 0, a);
      }
      expect(live.phase).toBe('done');
      expect(live.dealer).toEqual(solo.dealer);
      expect(bjlPayout(live.seats[0]!)).toBe(bjPayout(solo));
      expect(bjlStaked(live.seats[0]!)).toBe(bjStaked(solo));
    }
  });

  it('cinq places : la banque tire une seule fois pour tous, chaque main réglée contre la même main', () => {
    const rand = rng(11);
    for (let i = 0; i < 500; i++) {
      const r: BjlRound = bjlDeal(
        seats(seat('A'), seat('B'), seat('C'), seat('D'), seat('E')),
        shuffledShoe(fairDraws('b'.repeat(64), 'five', i), 6),
      );
      while (r.phase === 'playing') {
        const acts = bjlLegal(r, r.turn!);
        bjlAct(r, r.turn!, acts[Math.floor(rand() * acts.length)]!);
      }
      const used = r.seats.reduce(
        (n, s) => n + s!.hands.reduce((m, x) => m + x.cards.length, 0),
        0,
      );
      expect(used + r.dealer.length).toBe(r.pos);
      for (const s of r.seats) for (const x of s!.hands) expect(x.result).toBeDefined();
    }
  });
});
