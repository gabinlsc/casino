import Link from 'next/link';
import { GameGrid } from '@/components/GameGrid';
import { HomeHero } from '@/components/HomeHero';

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-8 px-4 py-6">
      <div className="grid items-start gap-6 md:grid-cols-[1.2fr_1fr]">
        <div className="flex flex-col gap-4">
          <h1 className="text-4xl leading-tight sm:text-5xl">
            Le casino <span className="hl">pour le plaisir</span>
          </h1>
          <p className="text-lg font-medium">
            Machines à sous, roulette, blackjack, poker… Tous les tirages sont vérifiables, toutes
            les règles publiées.
          </p>
          <p className="card-sm bg-banana p-3 font-bold">
            Jetons 100 % virtuels : ils ne s’achètent pas, ne se retirent pas, ne s’échangent pas et
            n’ont aucune valeur. Aucun gain réel.
          </p>
          <p className="flex flex-wrap gap-2">
            <Link className="btn btn-banana" href="/classements">
              Classements
            </Link>
            <Link className="btn btn-mint" href="/defis">
              Défis du jour
            </Link>
            <Link className="btn" href="/regles">
              Les règles
            </Link>
            <Link className="btn" href="/verifier">
              Vérifier une partie
            </Link>
            <Link className="btn" href="/jeu-responsable">
              Jeu responsable
            </Link>
          </p>
        </div>
        <HomeHero />
      </div>
      <GameGrid />
    </main>
  );
}
