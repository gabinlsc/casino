'use client';

import { useSyncExternalStore } from 'react';

/** Une seule fenêtre ouverte à la fois ; en ouvrir une ferme l'autre ; Échap ferme tout. */
export type PanelName = 'wallet' | 'account' | 'responsible' | 'fair' | 'reminder';

let current: PanelName | null = null;
const listeners = new Set<() => void>();

export function openPanel(name: PanelName | null): void {
  if (current === name) return;
  current = name;
  listeners.forEach((l) => l());
}

export const closePanel = (): void => openPanel(null);

export function usePanel(): PanelName | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
    () => null,
  );
}
