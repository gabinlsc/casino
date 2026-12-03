import { describe, expect, it } from 'vitest';
import { fairDraws, newDeck, type Card } from '../fair';
import { pkBotAction, pkBotStrength } from './bot';
import { pkAct, pkDeal, pkNextButton } from './holdem';

const h = (s: string) => s.split(' ') as Card[];

describe('adversaires de l’entraînement', () => {
  it('force : paires et grosses cartes devant, main du tableau seulement : faible', () => {
    expect(pkBotStrength(h('As Ad'), [])).toBeGreaterThan(pkBotStrength(h('7c 2d'), []));
    expect(pkBotStrength(h('Ks Qs'), [])).toBeGreaterThan(pkBotStrength(h('Kd 4c'), []));
    expect(pkBotStrength(h('7c 2d'), h('As Ad Ah Kc Kd'))).toBe(0.2);
    expect(pkBotStrength(h('Ac 2d'), h('As 9d 5h'))).toBe(0.45);
  });

  it('2 000 mains entre robots : toujours une décision légale, jetons conservés', () => {
    let stacks = [1000, 1000, 1000, 1000, null, 1000] as (number | null)[];
    let button = -1;
    let rnd = 0;
    for (let n = 0; n < 2000; n++) {
      if (stacks.filter((x) => x && x > 0).length < 2)
        stacks = [1000, 1000, 1000, 1000, null, 1000];
      const d = fairDraws('e'.repeat(64), 'bots', n);
      button = pkNextButton(
        stacks.map((x) => !!x && x > 0),
        button,
      );
      const hand = pkDeal(
        stacks.map((x, i) => (x && x > 0 ? { id: `b${i}`, name: `B${i}`, stack: x } : null)),
        button,
        { small: 5, big: 10 },
        d.shuffle(newDeck()),
      );
      for (let g = 0; hand.street !== 'done' && g < 200; g++)
        pkAct(
          hand,
          hand.toAct!,
          pkBotAction(hand, hand.toAct!, () => (rnd = (rnd * 9301 + 49297) % 233280) / 233280),
        );
      expect(hand.street).toBe('done');
      stacks = stacks.map((x, i) => (x === null ? null : (hand.seats[i]?.stack ?? x)));
      expect(stacks.reduce<number>((t, x) => t + (x ?? 0), 0)).toBe(5000);
    }
  });
});
