'use client';

import { REMINDER_EVERY_S, parisDay } from '@casino/shared';
import { useEffect } from 'react';
import { openPanel } from '@/lib/panels';
import { sfx } from '@/lib/sound';
import { useCasino } from './CasinoProvider';

const KEY = 'casino:reminded';

/** Ouvre le rappel à chaque heure de jeu franchie (compteur du serveur), une fois par heure et par jour. */
export function useHourlyReminder(): void {
  const { me } = useCasino();
  const played = me?.responsible?.playedTodaySeconds ?? 0;
  useEffect(() => {
    const hours = Math.floor(played / REMINDER_EVERY_S);
    if (hours < 1) return;
    const tag = `${parisDay(Date.now())}:${hours}`;
    try {
      if (window.sessionStorage.getItem(KEY) === tag) return;
      window.sessionStorage.setItem(KEY, tag);
    } catch {
      // stockage indisponible : le rappel peut réapparaître au rechargement, sans gravité
    }
    openPanel('reminder');
    sfx.notice();
  }, [played]);
}
