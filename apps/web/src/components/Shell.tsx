'use client';

import type { ReactNode } from 'react';
import { unlockAudio } from '@/lib/sound';
import { Banner } from './Banner';
import { CasinoProvider } from './CasinoProvider';
import { Footer } from './Footer';
import { Header } from './Header';
import { PanelHost } from './PanelHost';
import { StatusNotice } from './StatusNotice';
import { Toasts } from './Toasts';
import { useHourlyReminder } from './useHourlyReminder';

function Reminder() {
  useHourlyReminder();
  return null;
}

export function Shell({ children }: { children: ReactNode }) {
  return (
    <CasinoProvider>
      <div className="flex min-h-dvh flex-col" onPointerDown={unlockAudio}>
        <Banner />
        <Header />
        <StatusNotice />
        {children}
        <Footer />
      </div>
      <PanelHost />
      <Toasts />
      <Reminder />
    </CasinoProvider>
  );
}
