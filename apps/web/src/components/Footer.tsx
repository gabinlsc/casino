import Link from 'next/link';

const LINKS = [
  ['/regles', 'Règles'],
  ['/classements', 'Classements'],
  ['/defis', 'Défis et succès'],
  ['/jeu-responsable', 'Jeu responsable'],
  ['/verifier', 'Vérifier une partie'],
  ['/confidentialite', 'Confidentialité'],
  ['/mentions-legales', 'Mentions légales'],
] as const;

export function Footer() {
  return (
    <footer className="mt-auto bg-velvet-deep">
      <div className="mx-auto w-full max-w-6xl px-4 py-8">
        <p className="mb-3 max-w-[75ch]">
          Les jetons du casino sont 100 % virtuels : ils ne s’achètent pas, ne se retirent pas, ne
          s’échangent pas, ne se donnent pas entre joueurs et n’ont aucune valeur.
        </p>
        <nav aria-label="Informations" className="flex flex-wrap gap-x-6 font-bold">
          {LINKS.map(([href, label]) => (
            <Link
              key={href}
              className="inline-flex min-h-11 items-center underline-offset-4 hover:underline"
              href={href}
            >
              {label}
            </Link>
          ))}
          <a
            className="inline-flex min-h-11 items-center underline-offset-4 hover:underline"
            href="https://games.glsc.fr"
          >
            Jeux de glsc.fr
          </a>
        </nav>
      </div>
    </footer>
  );
}
