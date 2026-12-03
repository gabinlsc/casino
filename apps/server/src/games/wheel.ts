import { playWheel, wheelBetSchema, type WheelBet, type WheelOutcome } from '@casino/shared';
import type { OneShotGame } from './engine';

export const wheel: OneShotGame<WheelBet, WheelOutcome> = {
  id: 'wheel',
  schema: wheelBetSchema,
  stake: (b) => b.amount,
  play: playWheel,
};
