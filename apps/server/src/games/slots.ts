import {
  SLOT_MACHINES,
  playSlots,
  slotBetSchema,
  slotStake,
  type SlotBet,
  type SlotOutcome,
} from '@casino/shared';
import type { OneShotGame } from './engine';

/** Les trois machines à sous : même moteur, bandes et tables de gains différentes. */
export const slotGames: OneShotGame<SlotBet, SlotOutcome>[] = Object.values(SLOT_MACHINES).map(
  (m) => ({
    id: m.id,
    schema: slotBetSchema,
    stake: slotStake,
    play: (bet, draws) => playSlots(m, bet, draws),
  }),
);
