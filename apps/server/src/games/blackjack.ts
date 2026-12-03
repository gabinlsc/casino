import {
  bjAct,
  bjActionSchema,
  bjAutoFinish,
  bjBetSchema,
  bjDeal,
  bjExtraStake,
  bjPayout,
  bjView,
  type BjAction,
  type BjBet,
  type BjState,
  type BjView,
} from '@casino/shared';
import type { StepGame } from './engine';

export const blackjack: StepGame<BjBet, BjState, BjAction, BjView> = {
  id: 'blackjack',
  schema: bjBetSchema,
  actionSchema: bjActionSchema,
  stake: (bet) => bet.amount,
  start: bjDeal,
  extraStake: bjExtraStake,
  act: bjAct,
  steps: (s) => s.steps,
  done: (s) => s.phase === 'done',
  payout: bjPayout,
  view: bjView,
  autoFinish: bjAutoFinish,
};
