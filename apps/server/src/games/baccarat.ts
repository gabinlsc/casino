import { bacBetSchema, bacStake, playBaccarat, type BacBet, type BacOutcome } from '@casino/shared';
import type { OneShotGame } from './engine';

export const baccarat: OneShotGame<BacBet, BacOutcome> = {
  id: 'baccarat',
  schema: bacBetSchema,
  stake: bacStake,
  play: playBaccarat,
};
