import {
  vpActionSchema,
  vpBestHold,
  vpBetSchema,
  vpDeal,
  vpDraw,
  vpPayout,
  vpView,
  type VpAction,
  type VpBet,
  type VpState,
  type VpView,
} from '@casino/shared';
import type { StepGame } from './engine';

export const videoPoker: StepGame<VpBet, VpState, VpAction, VpView> = {
  id: 'video-poker',
  schema: vpBetSchema,
  actionSchema: vpActionSchema,
  stake: (bet) => bet.amount,
  start: vpDeal,
  extraStake: () => 0,
  act: vpDraw,
  steps: (s) => (s.done ? 1 : 0),
  done: (s) => s.done,
  payout: vpPayout,
  view: vpView,
  // Main abandonnée : on garde pour le joueur les cartes de la stratégie optimale.
  autoFinish: (s) => {
    if (!s.done) vpDraw(s, { hold: vpBestHold(s.hand) });
  },
};
