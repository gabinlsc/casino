import { diceBetSchema, playDice, type DiceBet, type DiceOutcome } from '@casino/shared';
import type { OneShotGame } from './engine';

export const dice: OneShotGame<DiceBet, DiceOutcome> = {
  id: 'dice',
  schema: diceBetSchema,
  stake: (b) => b.amount,
  play: playDice,
};
