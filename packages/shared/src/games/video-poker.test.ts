import { describe, expect, it } from 'vitest';
import { fairDraws, newDeck, type Card } from '../fair';
import {
  VP_HANDS,
  vpActionSchema,
  vpBestHold,
  vpBetSchema,
  vpDeal,
  vpDealFromDeck,
  vpDraw,
  vpEvaluate,
  vpHoldValues,
  vpPayout,
  vpRankIndices,
  vpView,
  type VpHandId,
} from './video-poker';
import { vpBuildSums, vpHoldEvs, vpOptimalRtp } from './video-poker-rtp';

const h = (s: string) => s.split(' ') as Card[];

describe('vidéo poker : combinaisons', () => {
  it('chaque combinaison, et les cas limites', () => {
    const cases: [string, VpHandId | null][] = [
      ['Th Jh Qh Kh Ah', 'royal'],
      ['9s Ts Js Qs Ks', 'straight-flush'],
      ['As 2s 3s 4s 5s', 'straight-flush'],
      ['7c 7d 7h 7s 2d', 'four'],
      ['3c 3d 3h 9s 9d', 'full'],
      ['2h 8h 9h Jh Kh', 'flush'],
      ['As 2d 3h 4s 5c', 'straight'],
      ['Ts Jd Qh Ks Ac', 'straight'],
      ['5c 5d 5h Ks 2d', 'three'],
      ['5c 5d Kh Ks 2d', 'two-pairs'],
      ['Jc Jd 4h 8s 2d', 'jacks'],
      ['Ac Ad 4h 8s 2d', 'jacks'],
      ['Tc Td 4h 8s 2d', null],
      ['Qs Kd Ah 2s 3c', null],
      ['2c 4d 6h 8s Tc', null],
    ];
    for (const [hand, id] of cases) expect(vpEvaluate(h(hand)), hand).toBe(id);
  });

  it('les 2 598 960 mains : nombre exact de chaque combinaison', () => {
    const counts: Record<string, number> = {};
    const r = [0, 0, 0, 0, 0];
    const s = [0, 0, 0, 0, 0];
    for (let a = 0; a < 52; a++)
      for (let b = a + 1; b < 52; b++)
        for (let c = b + 1; c < 52; c++)
          for (let d = c + 1; d < 52; d++)
            for (let e = d + 1; e < 52; e++) {
              [a, b, c, d, e].forEach((x, i) => {
                r[i] = x >> 2;
                s[i] = x & 3;
              });
              const id = vpRankIndices(r, s) ?? 'rien';
              counts[id] = (counts[id] ?? 0) + 1;
            }
    expect(counts).toEqual({
      royal: 4,
      'straight-flush': 36,
      four: 624,
      full: 3_744,
      flush: 5_108,
      straight: 10_200,
      three: 54_912,
      'two-pairs': 123_552,
      jacks: 337_920,
      rien: 2_598_960 - 4 - 36 - 624 - 3_744 - 5_108 - 10_200 - 54_912 - 123_552 - 337_920,
    });
  });
});

describe('vidéo poker : donne et tirage', () => {
  const deck = h(
    'As Ks Qs Js 2d Ts 9c 8c 7c 6c ' +
      newDeck()
        .filter((c) => !'As Ks Qs Js 2d Ts 9c 8c 7c 6c'.includes(c))
        .join(' '),
  );

  it('les cartes jetées sont remplacées par les suivantes du paquet, dans l’ordre', () => {
    const s = vpDealFromDeck({ amount: 5 }, deck);
    expect(s.hand).toEqual(h('As Ks Qs Js 2d'));
    expect(vpView(s)).toMatchObject({ done: false, held: null, dealt: null });
    vpDraw(s, { hold: [3, 0, 1, 2] });
    expect(s.hand).toEqual(h('As Ks Qs Js Ts'));
    expect(s.result).toBe('royal');
    expect(vpPayout(s)).toBe(4_000);
    expect(() => vpDraw(s, { hold: [] })).toThrow();
  });

  it('tout jeter : les 5 cartes suivantes', () => {
    const s = vpDealFromDeck({ amount: 1 }, deck);
    vpDraw(s, { hold: [] });
    expect(s.hand).toEqual(h('Ts 9c 8c 7c 6c'));
    expect(s.result).toBe('straight');
    expect(vpPayout(s)).toBe(4);
  });

  it('tout garder, mise et décision validées', () => {
    const s = vpDealFromDeck({ amount: 2 }, deck);
    vpDraw(s, { hold: [0, 1, 2, 3, 4] });
    expect(s.hand).toEqual(h('As Ks Qs Js 2d'));
    expect(vpPayout(s)).toBe(0);
    expect(vpBetSchema.safeParse({ amount: 1001 }).success).toBe(false);
    expect(vpActionSchema.safeParse({ hold: [1, 1] }).success).toBe(false);
    expect(vpActionSchema.safeParse({ hold: [5] }).success).toBe(false);
  });

  it('paquet entier mélangé par le tirage équitable', () => {
    const a = vpDeal({ amount: 1 }, fairDraws('a'.repeat(64), 'c', 0));
    expect(new Set(a.deck).size).toBe(52);
    expect(a.deck).toEqual(vpDeal({ amount: 1 }, fairDraws('a'.repeat(64), 'c', 0)).deck);
  });
});

describe('vidéo poker : stratégie optimale et retour exact', () => {
  it('table des gains 9/6', () => {
    expect(VP_HANDS.map((x) => x.pay)).toEqual([800, 50, 25, 9, 6, 4, 3, 2, 1]);
  });

  it('retour EXACT 99,5439 % et conseil identique au calcul exhaustif', () => {
    const sums = vpBuildSums();
    expect(vpOptimalRtp(sums).rtp).toBeCloseTo(0.995439, 6);
    // Le conseil (énumération directe des tirages) donne les mêmes espérances que l'inclusion-exclusion.
    const index = new Map(newDeck().map((c, i) => [c, i]));
    for (const hand of ['Js Qs Ks 2d 7c', '2s 7d 9h Jc 4s', '5h 5d 6h 7h 8h', 'As Ad Ah Kd Ks']) {
      const cards = h(hand).sort((x, y) => index.get(x)! - index.get(y)!);
      const evs = vpHoldEvs(
        sums,
        cards.map((c) => index.get(c)!),
      );
      for (const { hold, ev } of vpHoldValues(cards)) {
        const mask = hold.reduce((m, i) => m | (1 << i), 0);
        expect(ev, `${hand} ${hold.join('')}`).toBeCloseTo(evs[mask]!, 10);
      }
    }
  }, 120_000);

  it('quelques conseils connus', () => {
    // Quatre cartes à la royale valent mieux qu'une couleur servie.
    expect(vpBestHold(h('Ts Js Qs Ks 2s'))).toEqual([0, 1, 2, 3]);
    expect(vpBestHold(h('Jc Jd 4h 8s 2d'))).toEqual([0, 1]);
    // Carré : 25 avec ou sans la 5e carte ; à égalité, on garde tout.
    expect(vpBestHold(h('3c 3d 3h 3s 9d'))).toEqual([0, 1, 2, 3, 4]);
    // Rien du tout : on jette tout (ou on garde une haute carte).
    expect(vpBestHold(h('2c 4d 7h 9s Tc')).length).toBeLessThanOrEqual(1);
  }, 30_000);
});
