import {
  normalizeRouletteBet,
  pocketColor,
  rouletteBetSchema,
  roulettePayout,
  rouletteStake,
  spinRoulette,
  type RouletteBet,
  type RouletteOutcome,
} from '@casino/shared';
import type { OneShotGame } from './engine';

export const roulette: OneShotGame<RouletteBet, RouletteOutcome> = {
  id: 'roulette',
  schema: rouletteBetSchema,
  normalize: normalizeRouletteBet,
  stake: rouletteStake,
  play: (bet, draws) => {
    const pocket = spinRoulette(draws);
    return { outcome: { pocket, color: pocketColor(pocket) }, payout: roulettePayout(bet, pocket) };
  },
};
