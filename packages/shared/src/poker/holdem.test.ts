import { describe, expect, it } from 'vitest';
import { fairDraws, newDeck, type Card } from '../fair';
import {
  PkIllegal,
  pkAct,
  pkDeal,
  pkHandName,
  pkLegal,
  pkNextButton,
  pkPot,
  pkTimeoutAction,
  type PkHand,
} from './holdem';

const c = (s: string) => s.split(' ').filter(Boolean) as Card[];
const BL = { small: 10, big: 20 };
const P = (name: string, stack = 1000) => ({ id: name, name, stack });

/**
 * Paquet arrangé : `holes` dans l'ordre de distribution (à partir de la petite blind : 1re carte de chacun, puis
 * 2e carte de chacun), puis le tableau ; le reste du paquet complète.
 */
function deck(holes: string[], board = ''): Card[] {
  const hs = holes.map(c);
  const first = hs.map((h) => h[0]!);
  const second = hs.map((h) => h[1]!);
  const top = [...first, ...second, ...c(board)];
  return [...top, ...newDeck().filter((x) => !top.includes(x))];
}

const stacks = (h: PkHand) => h.seats.map((p) => p?.stack ?? null);

describe('hold’em : blinds et ordre de parole', () => {
  it('à 3 : petite blind à gauche du bouton, grosse ensuite, le bouton parle en premier', () => {
    const h = pkDeal([P('A'), P('B'), P('C')], 0, BL, deck(['As Ks', 'Qs Js', '2c 7d']));
    expect([h.sbSeat, h.bbSeat]).toEqual([1, 2]);
    expect(h.seats[1]!.hole).toEqual(c('As Ks'));
    expect(h.seats[0]!.hole).toEqual(c('2c 7d'));
    expect(stacks(h)).toEqual([1000, 990, 980]);
    expect(h.toAct).toBe(0);
    expect(pkLegal(h)).toMatchObject({ check: false, call: 20, raise: { min: 40, max: 1000 } });
  });

  it('à 2 : le bouton paie la petite blind, parle en premier avant le flop, en dernier après', () => {
    const h = pkDeal(
      [null, P('A'), null, P('B')],
      3,
      BL,
      deck(['As Ks', 'Qs Js'], '2c 3c 4c 5d 6d'),
    );
    expect([h.sbSeat, h.bbSeat, h.toAct]).toEqual([3, 1, 3]);
    pkAct(h, 3, { type: 'call' });
    expect(h.toAct).toBe(1); // option de la grosse blind
    expect(pkLegal(h)).toMatchObject({ check: true, raise: { min: 40 } });
    pkAct(h, 1, { type: 'check' });
    expect(h.street).toBe('flop');
    expect(h.board).toEqual(c('2c 3c 4c'));
    expect(h.toAct).toBe(1);
  });

  it('places vides et tapis à zéro ignorés ; bouton suivant', () => {
    expect(pkNextButton([true, false, true, false], 0)).toBe(2);
    expect(pkNextButton([true, false, true, false], 2)).toBe(0);
    expect(() => pkDeal([P('A'), null, P('B', 0)], 0, BL, newDeck())).toThrow();
  });

  it('pas son tour, parole impossible face à une mise', () => {
    const h = pkDeal([P('A'), P('B'), P('C')], 0, BL, newDeck());
    expect(() => pkAct(h, 1, { type: 'fold' })).toThrow(PkIllegal);
    expect(() => pkAct(h, 0, { type: 'check' })).toThrow(PkIllegal);
  });
});

describe('hold’em : relances', () => {
  it('relance minimale : la taille de la dernière relance complète', () => {
    const h = pkDeal([P('A'), P('B'), P('C')], 0, BL, newDeck());
    expect(() => pkAct(h, 0, { type: 'raise', to: 30 })).toThrow(PkIllegal);
    pkAct(h, 0, { type: 'raise', to: 60 }); // +40
    expect(pkLegal(h).raise).toEqual({ min: 100, max: 1000 });
    expect(() => pkAct(h, 1, { type: 'raise', to: 90 })).toThrow(PkIllegal);
    pkAct(h, 1, { type: 'raise', to: 150 }); // +90
    expect(pkLegal(h).raise).toEqual({ min: 240, max: 1000 });
  });

  it('un tapis incomplet ne rouvre pas les relances pour qui avait déjà parlé', () => {
    const h = pkDeal([P('A'), P('B', 140), P('C')], 0, BL, newDeck());
    pkAct(h, 0, { type: 'raise', to: 100 }); // relance de 80
    pkAct(h, 1, { type: 'raise', to: 140 }); // tapis : +40, incomplet
    // C n'avait pas parlé : il peut relancer (au moins 140 + 80).
    expect(pkLegal(h).raise?.min).toBe(220);
    pkAct(h, 2, { type: 'call' });
    // A avait parlé : suivre ou passer seulement.
    expect(h.toAct).toBe(0);
    expect(pkLegal(h)).toMatchObject({ call: 40, raise: null });
    pkAct(h, 0, { type: 'call' });
    expect(h.street).toBe('flop');
  });

  it('tapis pour moins que la relance minimale : permis', () => {
    const h = pkDeal([P('A', 50), P('B'), P('C')], 0, BL, newDeck());
    expect(pkLegal(h).raise).toEqual({ min: 40, max: 50 });
    pkAct(h, 0, { type: 'raise', to: 50 });
    expect(h.seats[0]!.allIn).toBe(true);
  });

  it('blind trop courte : tapis pour ce qu’il a, les autres suivent la grosse blind entière', () => {
    const h = pkDeal([P('A'), P('B'), P('C', 15)], 0, BL, newDeck());
    expect(h.seats[2]).toMatchObject({ bet: 15, allIn: true });
    expect(pkLegal(h).call).toBe(20);
  });
});

describe('hold’em : fins de main et pots', () => {
  it('tout le monde passe : la grosse blind gagne, sa mise non suivie lui revient', () => {
    const h = pkDeal([P('A'), P('B'), P('C')], 0, BL, newDeck());
    pkAct(h, 0, { type: 'fold' });
    pkAct(h, 1, { type: 'fold' });
    expect(h.street).toBe('done');
    expect(h.showdown).toBe(false);
    expect(stacks(h)).toEqual([1000, 990, 1010]);
  });

  it('tapis à trois, tapis différents : pot principal et pot annexe, le surplus non suivi rendu', () => {
    // Distribution à partir de la petite blind (place 1) : B, C, A.
    const h = pkDeal(
      [P('A', 500), P('B', 100), P('C', 300)],
      0,
      BL,
      deck(['Ah Ad', 'Kh Kd', '2c 7d'], '3s 8s 9h Jc 4d'),
    );
    // B (100) : as ; C (300) : rois ; A (500) : 7 haut.
    pkAct(h, 0, { type: 'raise', to: 500 });
    pkAct(h, 1, { type: 'call' });
    pkAct(h, 2, { type: 'call' });
    expect(h.street).toBe('done');
    expect(h.board).toHaveLength(5);
    expect(h.showdown).toBe(true);
    expect(h.pots.map((p) => p.amount)).toEqual([300, 400, 200]);
    expect(stacks(h)).toEqual([200, 300, 400]);
    expect(pkHandName(h, 1)).toBe('Paire de as');
  });

  it('partage à trois : le tableau joue une quinte', () => {
    const h = pkDeal(
      [P('A'), P('B'), P('C')],
      0,
      { small: 5, big: 10 },
      deck(['2c 3d', '2d 3c', '2h 4c'], 'Ts Js Qh Kd Ac'),
    );
    pkAct(h, 0, { type: 'call' });
    pkAct(h, 1, { type: 'call' });
    pkAct(h, 2, { type: 'check' });
    while (h.street !== 'done') pkAct(h, h.toAct!, { type: h.currentBet ? 'call' : 'check' });
    expect(h.won).toEqual([10, 10, 10]);
    expect(stacks(h)).toEqual([1000, 1000, 1000]);
  });

  it('partage à deux d’un pot impair : le jeton en trop au premier gagnant à gauche du bouton', () => {
    // Grosse blind de 11 : C la paie puis passe ; A et B se partagent 22 + 22 + 11 = 55.
    const h = pkDeal(
      [P('A'), P('B'), P('C')],
      0,
      { small: 5, big: 11 },
      deck(['2c 3d', '2d 3c', '2h 4c'], 'Ts Js Qh Kd Ac'),
    );
    pkAct(h, 0, { type: 'raise', to: 22 });
    pkAct(h, 1, { type: 'call' });
    pkAct(h, 2, { type: 'fold' });
    while (h.street !== 'done') pkAct(h, h.toAct!, { type: 'check' });
    expect(h.won).toEqual([27, 28, 0]);
  });

  it('tapis en suivant pour moins que la mise : pot principal partagé, pot annexe entre les autres', () => {
    const h = pkDeal(
      [P('A', 15), P('B'), P('C')],
      0,
      BL,
      deck(['2c 3d', '2d 3c', '9h 8c'], 'Ts Js Qh Kd Ac'),
    );
    expect(pkLegal(h)).toMatchObject({ call: 15, raise: null });
    pkAct(h, 0, { type: 'call' });
    pkAct(h, 1, { type: 'call' });
    pkAct(h, 2, { type: 'check' });
    while (h.street !== 'done') pkAct(h, h.toAct!, { type: h.currentBet ? 'call' : 'check' });
    // Principal 45 en trois (15 chacun), annexe 10 entre B et C (5 chacun).
    expect(h.pots.map((p) => p.amount)).toEqual([45, 10]);
    expect(h.won).toEqual([15, 20, 20]);
  });

  it('tout le monde à tapis : le tableau est déroulé', () => {
    const h = pkDeal([P('A', 100), P('B', 100)], 0, BL, newDeck());
    pkAct(h, 0, { type: 'raise', to: 100 });
    pkAct(h, 1, { type: 'call' });
    expect(h.street).toBe('done');
    expect(h.board).toHaveLength(5);
  });

  it('temps écoulé : parole si possible, sinon passer', () => {
    const h = pkDeal([P('A'), P('B')], 0, BL, newDeck());
    expect(pkTimeoutAction(h)).toEqual({ type: 'fold' });
    pkAct(h, 0, { type: 'call' });
    expect(pkTimeoutAction(h)).toEqual({ type: 'check' });
  });
});

describe('hold’em : conservation des jetons', () => {
  it('20 000 mains aux décisions aléatoires : aucun jeton créé ni perdu, chaque main se termine', () => {
    let x = 99;
    const rand = () => (x = (x * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
    for (let i = 0; i < 20_000; i++) {
      const n = 2 + (i % 5);
      const players = Array.from({ length: 6 }, (_, k) =>
        k < n ? P(`J${k}`, 1 + Math.floor(rand() * 600)) : null,
      );
      const before = players.reduce((t, p) => t + (p?.stack ?? 0), 0);
      const h = pkDeal(players, i % n, BL, fairDraws('d'.repeat(64), 'pk', i).shuffle(newDeck()));
      for (let guard = 0; h.street !== 'done'; guard++) {
        expect(guard).toBeLessThan(200);
        const l = pkLegal(h);
        const r = rand();
        if (l.raise && r < 0.3) {
          const to = l.raise.min + Math.floor(rand() * (l.raise.max - l.raise.min + 1));
          pkAct(h, l.seat!, { type: 'raise', to });
        } else if (r < 0.45 && !l.check) pkAct(h, l.seat!, { type: 'fold' });
        else pkAct(h, l.seat!, l.check ? { type: 'check' } : { type: 'call' });
      }
      const after = h.seats.reduce((t, p) => t + (p?.stack ?? 0), 0);
      expect(after).toBe(before);
      expect(h.won.reduce((a, b) => a + b, 0)).toBe(pkPot(h));
      expect(h.pots.reduce((t, p) => t + p.amount, 0)).toBe(pkPot(h));
      for (const p of h.seats) if (p) expect(p.stack).toBeGreaterThanOrEqual(0);
    }
  });
});
