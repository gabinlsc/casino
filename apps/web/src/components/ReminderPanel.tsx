'use client';

import { JOUEURS_INFO_SERVICE } from '@casino/shared';
import { formatDuration } from '@/lib/format';
import { closePanel, openPanel } from '@/lib/panels';
import { useCasino } from './CasinoProvider';

/** Rappel horaire du temps de jeu. */
export function ReminderPanel() {
  const { me } = useCasino();
  const played = me?.responsible?.playedTodaySeconds ?? 0;
  return (
    <>
      <p className="font-display text-2xl font-bold">
        Tu joues depuis {formatDuration(played)} aujourd’hui.
      </p>
      <p>
        Les jetons sont virtuels et n’ont aucune valeur : rien à regagner, rien à rattraper. C’est
        peut-être le bon moment pour souffler un peu.
      </p>
      <div className="flex flex-col gap-2 sm:flex-row">
        <button className="btn btn-mint flex-1" onClick={() => closePanel()}>
          Continuer
        </button>
        <button className="btn flex-1" onClick={() => openPanel('responsible')}>
          Faire une pause ou fixer une limite
        </button>
      </div>
      <p className="text-sm">
        {JOUEURS_INFO_SERVICE.name} : {JOUEURS_INFO_SERVICE.phone}
      </p>
    </>
  );
}
