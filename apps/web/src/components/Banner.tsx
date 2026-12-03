import { JOUEURS_INFO_SERVICE } from '@casino/shared';

/** Rappel permanent, en haut de chaque page. */
export function Banner() {
  return (
    <p className="border-b-3 border-ink bg-ink px-4 py-1.5 text-center text-xs font-bold text-white">
      Jetons virtuels · aucun gain réel · 18 ans et plus ·{' '}
      <a
        className="underline decoration-banana decoration-2 underline-offset-2"
        href={JOUEURS_INFO_SERVICE.url}
        target="_blank"
        rel="noopener noreferrer"
      >
        {JOUEURS_INFO_SERVICE.name} {JOUEURS_INFO_SERVICE.phone}
      </a>
    </p>
  );
}
