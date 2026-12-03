import { GAMES, GAME_CATEGORIES } from '@casino/shared';
import { Lock } from 'lucide-react';
import Link from 'next/link';

const BG = {
  banana: 'bg-banana',
  mint: 'bg-mint',
  coral: 'bg-coral',
  sky: 'bg-sky',
  peach: 'bg-peach',
  lilac: 'bg-lilac',
} as const;

export function GameGrid() {
  return (
    <div className="flex flex-col gap-8">
      {GAME_CATEGORIES.map((c) => (
        <section key={c.id} aria-labelledby={`cat-${c.id}`} className="flex flex-col gap-3">
          <h2 id={`cat-${c.id}`} className="text-2xl">
            {c.label}
          </h2>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {GAMES.filter((g) => g.category === c.id).map((g) => (
              <li
                key={g.id}
                className={`card relative flex flex-col gap-2 p-4 ${BG[g.color]} ${
                  g.ready ? 'transition hover:-translate-y-0.5 hover:shadow-pop-lg' : ''
                }`}
              >
                <h3 className="text-xl">
                  {g.ready ? (
                    <Link href={`/jeux/${g.id}`} className="after:absolute after:inset-0">
                      {g.name}
                    </Link>
                  ) : (
                    g.name
                  )}
                </h3>
                <p className="flex-1 text-sm font-medium">{g.pitch}</p>
                <p className="flex flex-wrap items-center gap-2 text-xs font-bold">
                  {g.rtp !== null && (
                    <span>Retour théorique {g.rtp.toLocaleString('fr-FR')} %</span>
                  )}
                  {g.profileOnly && (
                    <span className="inline-flex items-center gap-1">
                      <Lock className="h-3 w-3" strokeWidth={3} aria-hidden /> Profil glsc.fr
                    </span>
                  )}
                  {g.ready ? (
                    <span className="pill ml-auto bg-ink text-white">Jouer</span>
                  ) : (
                    <span className="pill ml-auto bg-white">Bientôt</span>
                  )}
                </p>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
