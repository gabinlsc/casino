import { JOUEURS_INFO_SERVICE } from '@casino/shared';

/** Rappel permanent, en haut de chaque page. */
export function Banner() {
  return (
    <p className="bg-velvet-deep px-4 py-2 text-center text-sm font-medium">
      <span className="inline-block">Jetons virtuels · aucun gain réel · 18 ans et plus</span>{' '}
      <a
        className="ml-2 inline-block font-bold underline underline-offset-4"
        href={JOUEURS_INFO_SERVICE.url}
        target="_blank"
        rel="noopener noreferrer"
      >
        {JOUEURS_INFO_SERVICE.name} {JOUEURS_INFO_SERVICE.phone}
      </a>
    </p>
  );
}
