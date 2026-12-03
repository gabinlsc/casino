import Link from 'next/link';

export function Footer() {
  return (
    <footer className="mx-auto mt-auto w-full max-w-5xl px-4 pb-8 pt-10">
      <p className="mb-3 text-sm font-medium">
        Les jetons du casino sont 100 % virtuels : ils ne s’achètent pas, ne se retirent pas, ne
        s’échangent pas, ne se donnent pas entre joueurs et n’ont aucune valeur.
      </p>
      <nav aria-label="Informations" className="flex flex-wrap gap-x-4 gap-y-2 text-sm font-bold">
        <Link className="underline" href="/regles">
          Règles
        </Link>
        <Link className="underline" href="/classements">
          Classements
        </Link>
        <Link className="underline" href="/defis">
          Défis et succès
        </Link>
        <Link className="underline" href="/jeu-responsable">
          Jeu responsable
        </Link>
        <Link className="underline" href="/verifier">
          Vérifier une partie
        </Link>
        <Link className="underline" href="/confidentialite">
          Confidentialité
        </Link>
        <Link className="underline" href="/mentions-legales">
          Mentions légales
        </Link>
        <a className="underline" href="https://games.glsc.fr">
          Jeux de glsc.fr
        </a>
      </nav>
    </footer>
  );
}
