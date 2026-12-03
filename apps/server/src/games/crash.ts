import {
  crashAct,
  crashActionSchema,
  crashAutoFinish,
  crashBetSchema,
  crashDelay,
  crashPayout,
  crashStart,
  crashView,
  type CrashAction,
  type CrashBet,
  type CrashState,
  type CrashView,
} from '@casino/shared';
import type { StepGame } from './engine';

/** Crash en solo : la courbe suit l'horloge du serveur, seule juge de l'instant d'encaissement. */
export const crash: StepGame<CrashBet, CrashState, CrashAction, CrashView> = {
  id: 'crash',
  schema: crashBetSchema,
  actionSchema: crashActionSchema,
  stake: (bet) => bet.amount,
  start: (bet, draws) => crashStart(bet, draws, Date.now()),
  extraStake: () => 0,
  act: (s, a) => crashAct(s, a, Date.now()),
  steps: (s) => (s.done ? 1 : 0),
  done: (s) => s.done,
  payout: (s) => crashPayout(s.amount, s.cashout),
  view: (s) => crashView(s, Date.now()),
  autoFinish: crashAutoFinish,
  delay: (s, a) => crashDelay(s, a, Date.now()),
};
