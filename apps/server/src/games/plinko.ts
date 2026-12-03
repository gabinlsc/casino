import { playPlinko, plinkoBetSchema, type PlinkoBet, type PlinkoOutcome } from '@casino/shared';
import type { OneShotGame } from './engine';

export const plinko: OneShotGame<PlinkoBet, PlinkoOutcome> = {
  id: 'plinko',
  schema: plinkoBetSchema,
  stake: (b) => b.amount,
  play: playPlinko,
};
