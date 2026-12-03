'use client';

import { useEffect } from 'react';
import { closePanel, usePanel, type PanelName } from '@/lib/panels';
import { AccountPanel } from './AccountPanel';
import { FairPanel } from './FairPanel';
import { Modal } from './Modal';
import { ReminderPanel } from './ReminderPanel';
import { ResponsiblePanel } from './ResponsiblePanel';
import { WalletPanel } from './WalletPanel';

const PANELS: Record<PanelName, { title: string; tone?: string; body: () => React.ReactNode }> = {
  wallet: { title: 'Portefeuille', body: () => <WalletPanel /> },
  account: { title: 'Mon compte', body: () => <AccountPanel /> },
  responsible: { title: 'Jeu responsable', body: () => <ResponsiblePanel /> },
  fair: { title: 'Équité prouvable', body: () => <FairPanel /> },
  reminder: { title: 'Petit rappel', tone: 'bg-cream', body: () => <ReminderPanel /> },
};

/** Affiche la fenêtre ouverte (une seule à la fois) ; Échap la ferme. */
export function PanelHost() {
  const open = usePanel();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closePanel();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  if (!open) return null;
  const p = PANELS[open];
  return (
    <Modal key={open} title={p.title} tone={p.tone} onClose={closePanel}>
      {p.body()}
    </Modal>
  );
}
