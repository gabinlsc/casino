import {
  minesAct,
  minesActionSchema,
  minesAutoFinish,
  minesBetSchema,
  minesSettle,
  minesStart,
  minesView,
  type MinesAction,
  type MinesBet,
  type MinesState,
  type MinesView,
} from '@casino/shared';
import type { StepGame } from './engine';

export const mines: StepGame<MinesBet, MinesState, MinesAction, MinesView> = {
  id: 'mines',
  schema: minesBetSchema,
  actionSchema: minesActionSchema,
  stake: (bet) => bet.amount,
  start: minesStart,
  extraStake: () => 0,
  act: minesAct,
  steps: (s) => s.actions,
  done: (s) => s.done,
  payout: minesSettle,
  view: minesView,
  // Partie abandonnée : encaissée au multiplicateur atteint, ou mise rendue si aucune case n'a été découverte.
  autoFinish: minesAutoFinish,
};
