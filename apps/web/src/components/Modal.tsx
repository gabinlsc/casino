'use client';

import { X } from 'lucide-react';
import { useEffect, useId, useRef, type ReactNode } from 'react';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea, [tabindex]:not([tabindex="-1"])';

/**
 * Fenêtre modale : titre, fermeture par la croix, Échap (géré par PanelHost) ou un clic à côté ; le focus reste
 * dans la fenêtre et revient à l'élément d'origine à la fermeture.
 */
export function Modal({
  title,
  onClose,
  children,
  tone = 'bg-white',
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  tone?: string;
}) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const first = box.current?.querySelector<HTMLElement>(
      'input:not([disabled]), select, textarea',
    );
    (first ?? box.current)?.focus();
    return () => previous?.focus();
  }, []);

  const trap = (e: React.KeyboardEvent) => {
    if (e.key !== 'Tab' || !box.current) return;
    const items = [...box.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
    if (!items.length) return;
    const [a, z] = [items[0]!, items[items.length - 1]!];
    if (e.shiftKey && document.activeElement === a) {
      e.preventDefault();
      z.focus();
    } else if (!e.shiftKey && document.activeElement === z) {
      e.preventDefault();
      a.focus();
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-end justify-center bg-ink/40 p-3 sm:items-center"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-labelledby={id}
        tabIndex={-1}
        onKeyDown={trap}
        className={`card flex max-h-[88dvh] w-full max-w-lg animate-modal flex-col outline-none ${tone}`}
      >
        <div className="flex items-center gap-3 border-b-3 border-ink px-4 py-3">
          <h2 id={id} className="flex-1 text-xl">
            {title}
          </h2>
          <button className="btn !min-h-9 !px-2 !py-1" onClick={onClose} aria-label="Fermer">
            <X className="h-4 w-4" strokeWidth={3} />
          </button>
        </div>
        <div className="flex flex-col gap-4 overflow-y-auto p-4">{children}</div>
      </div>
    </div>
  );
}
