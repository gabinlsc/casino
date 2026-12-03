'use client';

import { GraduationCap, X } from 'lucide-react';
import { useEffect, useState } from 'react';

export interface TutorialStep {
  text: string;
  /** Étape « à faire » : elle se valide toute seule quand le joueur l'a faite. */
  done?: boolean;
}

/**
 * Tutoriel interactif, posé au-dessus du jeu (pas une fenêtre : on joue pendant qu'il guide). Une étape « à faire »
 * passe à la suivante dès que le joueur l'a faite.
 */
export function Tutorial({
  steps,
  open,
  onClose,
}: {
  steps: TutorialStep[];
  open: boolean;
  onClose: () => void;
}) {
  const [i, setI] = useState(0);
  const step = steps[Math.min(i, steps.length - 1)]!;

  useEffect(() => {
    if (open) setI(0);
  }, [open]);
  useEffect(() => {
    if (open && step.done && i < steps.length - 1) setI(i + 1);
  }, [open, step.done, i, steps.length]);

  if (!open) return null;
  const last = i === steps.length - 1;
  return (
    <section
      aria-label="Tutoriel"
      aria-live="polite"
      className="card-sm flex flex-col gap-2 bg-lilac p-3"
    >
      <div className="flex items-center gap-2">
        <GraduationCap className="h-5 w-5" strokeWidth={3} aria-hidden />
        <p className="flex-1 font-display font-bold">
          Tutoriel · étape {i + 1} sur {steps.length}
        </p>
        <button aria-label="Fermer le tutoriel" onClick={onClose}>
          <X className="h-4 w-4" strokeWidth={3} aria-hidden />
        </button>
      </div>
      <p className="font-medium">{step.text}</p>
      <div className="flex gap-2">
        <button className="btn !min-h-9 !py-1" disabled={i === 0} onClick={() => setI(i - 1)}>
          Précédent
        </button>
        {last ? (
          <button className="btn btn-ink !min-h-9 !py-1" onClick={onClose}>
            Terminer
          </button>
        ) : (
          <button
            className="btn !min-h-9 !py-1"
            disabled={step.done === false}
            onClick={() => setI(i + 1)}
          >
            {step.done === false ? 'À toi de jouer…' : 'Suivant'}
          </button>
        )}
      </div>
    </section>
  );
}

const KEY = (game: string) => `casino:tuto:${game}`;

/** Le tutoriel s'ouvre tout seul à la première visite du jeu. */
export function useTutorial(game: string): [boolean, (open: boolean) => void] {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    try {
      if (!window.localStorage.getItem(KEY(game))) setOpen(true);
    } catch {
      // stockage indisponible : pas d'ouverture automatique
    }
  }, [game]);
  return [
    open,
    (o: boolean) => {
      setOpen(o);
      if (!o)
        try {
          window.localStorage.setItem(KEY(game), '1');
        } catch {
          // ignoré
        }
    },
  ];
}
