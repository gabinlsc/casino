'use client';

import { useSyncExternalStore } from 'react';

const QUERY = '(prefers-reduced-motion: reduce)';

/** Vrai si le système demande moins d'animations : les jeux montrent alors le résultat sans le faire tourner. */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(
    (l) => {
      const m = window.matchMedia(QUERY);
      m.addEventListener('change', l);
      return () => m.removeEventListener('change', l);
    },
    () => window.matchMedia(QUERY).matches,
    () => false,
  );
}
