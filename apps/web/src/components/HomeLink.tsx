/** Retour à la Salle de jeux, commun à tous les jeux de glsc.fr. */
export const HomeLink = ({ named = false }: { named?: boolean }) => (
  <a
    href="https://games.glsc.fr"
    className="flex min-h-11 min-w-11 shrink-0 items-center gap-2.5 font-bold"
  >
    <img src="/icon.svg" alt="" width="36" height="36" />
    <span className={named ? '' : 'sr-only sm:not-sr-only'}>Salle de jeux</span>
  </a>
);
