'use client';

import { JOUEURS_INFO_SERVICE } from '@casino/shared';
import { useState } from 'react';
import { confirmAdult } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { toastError } from '@/lib/toast';
import { useCasino } from './CasinoProvider';

/** Pourquoi on ne peut pas jouer maintenant : pause, limite atteinte, majorité à confirmer, serveur injoignable. */
export function StatusNotice() {
  const { me, offline, setMe } = useCasino();
  const [adult, setAdult] = useState(false);
  const block = me?.responsible?.block;

  if (offline)
    return (
      <Notice tone="bg-coral">
        Le casino ne répond pas pour l’instant. Nouvelle tentative dans une minute.
      </Notice>
    );
  if (!me?.user || !block) return null;
  if (block === 'paused')
    return (
      <Notice tone="bg-sky">
        Pause en cours jusqu’au {formatDateTime(me.responsible!.pauseUntil!)}. Les jeux et les bonus
        reprendront ensuite. Besoin d’en parler ? {JOUEURS_INFO_SERVICE.name},{' '}
        {JOUEURS_INFO_SERVICE.phone}.
      </Notice>
    );
  if (block === 'limit')
    return (
      <Notice tone="bg-sky">
        Tu as atteint ta limite de temps de jeu pour aujourd’hui. À demain !
      </Notice>
    );
  return (
    <Notice tone="bg-banana">
      <form
        className="flex flex-col gap-2 sm:flex-row sm:items-center"
        onSubmit={(e) => {
          e.preventDefault();
          confirmAdult().then(setMe).catch(toastError);
        }}
      >
        <label className="flex flex-1 items-center gap-2">
          <input
            type="checkbox"
            className="h-5 w-5 accent-ink"
            checked={adult}
            onChange={(e) => setAdult(e.target.checked)}
          />
          J’ai 18 ans ou plus.
        </label>
        <button className="btn btn-ink" disabled={!adult}>
          Confirmer
        </button>
      </form>
    </Notice>
  );
}

function Notice({ tone, children }: { tone: string; children: React.ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-5xl px-4">
      <div role="status" className={`card-sm p-3 text-sm font-medium ${tone}`}>
        {children}
      </div>
    </div>
  );
}
