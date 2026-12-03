import { describe, expect, it } from 'vitest';
import { fairDraws, newDeck, type Card } from '../fair';
import {
  BjIllegal,
  basicStrategy,
  bjAct,
  bjAutoFinish,
  bjBetSchema,
  bjDeal,
  bjDealFromShoe,
  bjExtraStake,
  bjLegal,
  bjPayout,
  bjStaked,
  bjView,
  handValue,
  type BjAction,
  type BjState,
} from './blackjack';

/** Sabot imposé : joueur, banque visible, joueur, banque cachée, puis les cartes suivantes ; complété au hasard. */
function shoe(...cards: Card[]): Card[] {
  const rest = newDeck().filter((c) => !cards.includes(c));
  return [...cards, ...rest, ...rest, ...rest];
}
const deal = (amount: number, ...cards: Card[]) => bjDealFromShoe({ amount }, shoe(...cards));
const play = (s: BjState, ...actions: BjAction[]) => {
  for (const a of actions) bjAct(s, a);
  return s;
};

describe('blackjack : valeurs', () => {
  it('as souple ou dur, figures à 10', () => {
    expect(handValue(['As', 'Kd'])).toEqual({ total: 21, soft: true });
    expect(handValue(['As', '6d'])).toEqual({ total: 17, soft: true });
    expect(handValue(['As', '6d', 'Th'])).toEqual({ total: 17, soft: false });
    expect(handValue(['As', 'Ad', '9h'])).toEqual({ total: 21, soft: true });
    expect(handValue(['Qs', 'Jd', '2h'])).toEqual({ total: 22, soft: false });
  });

  it('mise paire et positive seulement', () => {
    expect(bjBetSchema.safeParse({ amount: 10 }).success).toBe(true);
    expect(bjBetSchema.safeParse({ amount: 11 }).success).toBe(false);
    expect(bjBetSchema.safeParse({ amount: 0 }).success).toBe(false);
  });
});

describe('blackjack : déroulement', () => {
  it('blackjack du joueur payé 3 pour 2, tout de suite, sans tirage de la banque', () => {
    const s = deal(10, 'As', '9d', 'Kh', '7c');
    expect(s.phase).toBe('done');
    expect(s.hands[0]!.result).toBe('blackjack');
    expect(bjPayout(s)).toBe(25);
    expect(s.dealer).toHaveLength(2);
  });

  it('banque avec une figure : vérifie son blackjack, la manche s’arrête', () => {
    const lose = deal(10, '9s', 'Kd', '9h', 'Ac');
    expect(lose.phase).toBe('done');
    expect(lose.hands[0]!.result).toBe('lose');
    expect(bjPayout(lose)).toBe(0);
    const push = deal(10, 'As', 'Kd', 'Qh', 'Ac');
    expect(push.hands[0]!.result).toBe('push');
    expect(bjPayout(push)).toBe(10);
  });

  it('banque avec un as : assurance proposée, payée 2 pour 1 si blackjack', () => {
    const s = deal(10, '9s', 'Ad', '9h', 'Kc');
    expect(s.phase).toBe('insurance');
    expect(bjLegal(s)).toEqual(['insure', 'no-insure']);
    expect(bjExtraStake(s, 'insure')).toBe(5);
    play(s, 'insure');
    expect(s.phase).toBe('done');
    expect(bjStaked(s)).toBe(15);
    expect(bjPayout(s)).toBe(15); // main perdue, assurance 5 → 15 : on récupère exactement sa mise
    // Sans blackjack de la banque, l'assurance est perdue et on joue.
    const t = play(deal(10, '9s', 'Ad', '9h', '7c'), 'insure');
    expect(t.phase).toBe('player');
    play(t, 'stand');
    expect(t.hands[0]!.result).toBe('push'); // 18 contre as + 7 (18 souple : la banque reste)
  });

  it('blackjack contre un as sans blackjack de la banque : 3 pour 2 après l’assurance refusée', () => {
    const s = play(deal(10, 'As', 'Ad', 'Kh', '7c'), 'no-insure');
    expect(s.hands[0]!.result).toBe('blackjack');
    expect(bjPayout(s)).toBe(25);
  });

  it('carte jusqu’à sauter : la banque ne tire pas, la mise est perdue', () => {
    const s = play(deal(10, 'Ts', '6d', '5h', '9c', 'Kd'), 'hit');
    expect(s.hands[0]!.result).toBe('bust');
    expect(s.dealer).toHaveLength(2);
    expect(bjPayout(s)).toBe(0);
  });

  it('21 en tirant : la main s’arrête toute seule', () => {
    const s = play(deal(10, 'Ts', '6d', '5h', 'Tc', '6c', 'Kd'), 'hit');
    expect(handValue(s.hands[0]!.cards).total).toBe(21);
    expect(s.phase).toBe('done');
    expect(s.hands[0]!.result).toBe('win');
  });

  it('la banque reste sur 17 souple et tire jusqu’à 17', () => {
    const soft = play(deal(10, 'Ts', 'Ad', '8h', '6c'), 'no-insure', 'stand');
    expect(soft.dealer).toEqual(['Ad', '6c']);
    expect(soft.hands[0]!.result).toBe('win');
    const draws = play(deal(10, 'Ts', '5d', '8h', '6c', '2s', '3h', 'Kd'), 'stand');
    // 5 + 6 + 2 + 3 = 16 : la banque tire encore, et saute avec le roi.
    expect(draws.dealer).toEqual(['5d', '6c', '2s', '3h', 'Kd']);
    expect(soft.hands[0]!.payout).toBe(20);
    expect(draws.hands[0]!.result).toBe('win');
  });

  it('doubler : mise doublée, une seule carte', () => {
    const s = deal(10, '6s', '6d', '5h', 'Tc', '9d', '5s');
    expect(bjExtraStake(s, 'double')).toBe(10);
    play(s, 'double');
    expect(s.hands[0]).toMatchObject({ bet: 20, doubled: true, done: true });
    expect(s.hands[0]!.cards).toEqual(['6s', '5h', '9d']);
    expect(bjStaked(s)).toBe(20);
    // Banque 6 + T = 16, tire 5 → 21.
    expect(s.hands[0]!.result).toBe('lose');
    // Plus de double après 3 cartes.
    const t = play(deal(10, '2s', '9d', '3h', '8c', '4d'), 'hit');
    expect(bjLegal(t)).toEqual(['hit', 'stand']);
    expect(() => bjAct(t, 'double')).toThrow(BjIllegal);
  });

  it('séparer jusqu’à 4 mains, doubler après séparation', () => {
    const s = deal(10, '8s', '6d', '8h', 'Tc', '8d', '3c', '8c', '2s', '2h', '9s', 'Ks', 'Kh');
    expect(bjLegal(s)).toContain('split');
    play(s, 'split'); // 8s 8d | 8h 3c
    expect(s.hands.map((h) => h.cards)).toEqual([
      ['8s', '8d'],
      ['8h', '3c'],
    ]);
    play(s, 'split'); // 8s 8c | 8d 2s | 8h 3c
    play(s, 'split'); // 8s 2h | 8c 9s | 8d 2s | 8h 3c
    expect(s.hands).toHaveLength(4);
    expect(bjStaked(s)).toBe(40);
    expect(s.hands[0]!.cards).toEqual(['8s', '2h']);
    play(s, 'double'); // 8s 2h Ks = 20
    expect(s.hands[0]!.bet).toBe(20);
    expect(s.active).toBe(1);
    play(s, 'stand', 'stand', 'stand');
    expect(s.phase).toBe('done');
    expect(bjStaked(s)).toBe(50);
    expect(s.hands.every((h) => h.split)).toBe(true);
    // Banque 6 + T = 16, tire Kh → 26 : toutes les mains en jeu gagnent.
    expect(s.dealer).toEqual(['6d', 'Tc', 'Kh']);
    expect(bjPayout(s)).toBe(100);
  });

  it('pas de 5e main', () => {
    const s = deal(10, '8s', '6d', '8h', 'Tc', '8d', '8c', '8s', '8h', '8d', '8c', '8s');
    play(s, 'split', 'split', 'split');
    expect(s.hands).toHaveLength(4);
    expect(s.hands[0]!.cards).toEqual(['8s', '8d']);
    expect(bjLegal(s)).not.toContain('split');
  });

  it('as séparés : une carte chacun, 21 payé 1 pour 1 (pas un blackjack)', () => {
    const s = play(deal(10, 'As', '9d', 'Ah', '7c', 'Kd', 'Ac'), 'split');
    expect(s.phase).toBe('done');
    expect(s.hands.map((h) => h.cards)).toEqual([
      ['As', 'Kd'],
      ['Ah', 'Ac'],
    ]);
    expect(s.hands[0]!.result).toBe('win');
    expect(s.hands[0]!.payout).toBe(20);
    // Banque 9 + 7 = 16, tire le 2 de trèfle (première carte du reste du sabot) : 18, le 12 perd.
    expect(s.dealer).toEqual(['9d', '7c', '2c']);
    expect(s.hands[1]!.result).toBe('lose');
  });

  it('vue publique : ni le sabot ni la carte cachée avant la fin', () => {
    const s = deal(10, 'Ts', '6d', '7h', 'Tc', 'Kd');
    const v = bjView(s);
    expect(v.dealer).toEqual(['6d', null]);
    expect(v.dealerTotal).toBeNull();
    expect(JSON.stringify(v)).not.toContain('Tc');
    expect(v).not.toHaveProperty('shoe');
    expect(v.legal).toEqual(['hit', 'stand', 'double']);
    play(s, 'stand');
    expect(bjView(s).dealer[1]).toBe('Tc');
    expect(bjView(s).hands[0]!.result).toBe('win');
  });

  it('reprise d’une manche abandonnée : assurance refusée, on reste partout', () => {
    const s = deal(10, '8s', 'Ad', '8h', '7c', '3d', '4c');
    bjAutoFinish(s);
    expect(s.phase).toBe('done');
    expect(s.insurance).toBe(0);
    expect(s.hands[0]!.cards).toHaveLength(2);
  });

  it('tirage équitable : le sabot complet (6 jeux) dépend de la graine', () => {
    const a = bjDeal({ amount: 2 }, fairDraws('s'.repeat(64), 'c', 1));
    expect(a.shoe).toHaveLength(312);
    expect(new Set(a.shoe).size).toBe(52);
    expect(bjDeal({ amount: 2 }, fairDraws('s'.repeat(64), 'c', 1)).shoe).toEqual(a.shoe);
    expect(bjDeal({ amount: 2 }, fairDraws('s'.repeat(64), 'c', 2)).shoe).not.toEqual(a.shoe);
  });
});

describe('blackjack : stratégie de base', () => {
  const adv = (cards: Card[], up: Card, legal: BjAction[] = ['hit', 'stand', 'double', 'split']) =>
    basicStrategy(cards, up, legal);
  it('quelques cas de la table', () => {
    expect(adv(['Ts', '6d'], '7c')).toBe('hit');
    expect(adv(['Ts', '6d'], '6c')).toBe('stand');
    expect(adv(['Ts', '2d'], '3c')).toBe('hit');
    expect(adv(['Ts', '2d'], '4c')).toBe('stand');
    expect(adv(['6s', '5d'], 'Tc')).toBe('double');
    expect(adv(['6s', '5d'], 'Ac')).toBe('hit');
    expect(adv(['2s', '3d', '6c'], '5c', ['hit', 'stand'])).toBe('hit'); // 11 sans pouvoir doubler
    expect(adv(['As', '7d'], '2c')).toBe('stand');
    expect(adv(['As', '7d'], '5c')).toBe('double');
    expect(adv(['As', '7d'], '5c', ['hit', 'stand'])).toBe('stand');
    expect(adv(['As', '7d'], '9c')).toBe('hit');
    expect(adv(['As', '2d'], '5c')).toBe('double');
    expect(adv(['8s', '8d'], 'Ac')).toBe('split');
    expect(adv(['Ts', 'Kd'], '6c')).toBe('stand');
    expect(adv(['9s', '9d'], '7c')).toBe('stand');
    expect(adv(['9s', '9d'], '8c')).toBe('split');
    expect(adv(['5s', '5d'], '6c')).toBe('double');
    expect(adv(['As', 'Ad'], 'Tc')).toBe('split');
    expect(adv(['8s', '8d'], 'Ac', ['hit', 'stand', 'double'])).toBe('hit');
    expect(adv(['9s', 'Ad'], 'Ac', ['insure', 'no-insure'])).toBe('no-insure');
    expect(adv(['2s', '3d'], '5c')).toBe('hit');
  });
});

describe('blackjack : retour au joueur', () => {
  it('stratégie de base sur 150 000 mains : 99,6 % attendu (simulation de 80 millions dans scripts/)', () => {
    // Générateur reproductible (mulberry32, arithmétique 32 bits exacte) : seules les règles comptent ici.
    let seed = 12345;
    const rnd = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
    };
    const base = [0, 1, 2, 3, 4, 5].flatMap(() => newDeck());
    const N = 150_000;
    let net = 0;
    for (let i = 0; i < N; i++) {
      const sh = base.slice();
      for (let k = 0; k < 80; k++) {
        const j = k + Math.floor(rnd() * (sh.length - k));
        [sh[k], sh[j]] = [sh[j]!, sh[k]!];
      }
      const s = bjDealFromShoe({ amount: 2 }, sh);
      while (s.phase !== 'done')
        bjAct(s, basicStrategy(s.hands[s.active]!.cards, s.dealer[0]!, bjLegal(s)));
      expect(bjPayout(s)).toBeGreaterThanOrEqual(0);
      net += (bjPayout(s) - bjStaked(s)) / 2;
    }
    // Écart type d'une main ≈ 1,15 : sur 150 000 mains, 3 écarts types ≈ 0,9 point.
    expect(1 + net / N).toBeGreaterThan(0.987);
    expect(1 + net / N).toBeLessThan(1.005);
  });
});
