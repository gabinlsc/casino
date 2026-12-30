'use client';

import { X } from 'lucide-react';
import { dismissToast, useToasts } from '@/lib/toast';

const TONE = { ok: 'bg-gain', error: 'bg-loss', info: 'bg-mist' } as const;

export function Toasts() {
  const toasts = useToasts();
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed left-1/2 top-3 z-50 flex w-[min(92vw,26rem)] -translate-x-1/2 flex-col gap-2"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          role={t.kind === 'error' ? 'alert' : 'status'}
          className={`card-sm pointer-events-auto flex animate-toast items-center gap-3 px-4 py-2 ${TONE[t.kind]}`}
        >
          <p className="min-w-0 flex-1 font-bold">{t.text}</p>
          <button
            className="-my-1 -mr-2 grid h-11 w-11 shrink-0 place-items-center"
            aria-label="Fermer le message"
            onClick={() => dismissToast(t.id)}
          >
            <X className="h-4 w-4" strokeWidth={2.2} aria-hidden />
          </button>
        </div>
      ))}
    </div>
  );
}
