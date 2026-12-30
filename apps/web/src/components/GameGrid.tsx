import { GAMES, type GameCategory, type GameInfo } from '@casino/shared';
import Link from 'next/link';
import { Cabinet, GameArt } from './GameArt';

const of = (c: GameCategory) => GAMES.filter((g) => g.category === c);

/** Nom, une phrase, et ce qu'il faut savoir avant de s'asseoir : le retour théorique, et si un profil est requis. */
function Facts({ g }: { g: GameInfo }) {
  return (
    <>
      <h3 className="text-xl">
        {g.ready ? (
          <Link
            href={`/jeux/${g.id}`}
            className="underline-offset-4 after:absolute after:inset-0 group-hover:underline"
          >
            {g.name}
          </Link>
        ) : (
          g.name
        )}
      </h3>
      <p className="text-[15px] leading-snug">{g.ready ? g.pitch : 'Bientôt'}</p>
      {g.rtp !== null && (
        <p className="text-sm leading-snug">
          Retour théorique {g.rtp.toLocaleString('fr-FR')} %
          {g.profileOnly && ', profil glsc.fr requis'}
        </p>
      )}
      {g.rtp === null && g.profileOnly && <p className="text-sm">Profil glsc.fr requis</p>}
    </>
  );
}

function Table({ id, label, cols }: { id: GameCategory; label: string; cols: string }) {
  return (
    <section aria-labelledby={`cat-${id}`} className="flex flex-col gap-4">
      <h2 id={`cat-${id}`} className="text-2xl sm:text-3xl">
        {label}
      </h2>
      <ul className={`felt grid flex-1 gap-x-4 gap-y-7 p-5 sm:p-8 ${cols}`}>
        {of(id).map((g) => (
          <li
            key={g.id}
            className="group relative grid grid-cols-[92px_minmax(0,1fr)] content-start items-center gap-x-4 gap-y-3 sm:flex sm:flex-col sm:items-start"
          >
            <GameArt
              id={g.id}
              className="h-auto w-full sm:w-[136px] sm:transition-transform sm:group-hover:-translate-y-1"
            />
            <div className="flex flex-col gap-1">
              <Facts g={g} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** La salle : les machines contre le mur, puis une table par famille de jeux. */
export function GameGrid() {
  return (
    <div className="flex flex-col gap-12 sm:gap-16">
      <section aria-labelledby="cat-machines" className="flex flex-col gap-4">
        <h2 id="cat-machines" className="text-2xl sm:text-3xl">
          Machines à sous
        </h2>
        <ul className="grid gap-x-6 gap-y-8 sm:grid-cols-3">
          {of('machines').map((g) => (
            <li
              key={g.id}
              className="group relative grid grid-cols-[132px_minmax(0,1fr)] items-end gap-x-4 gap-y-4 sm:flex sm:flex-col sm:items-stretch"
            >
              <div className="border-b-8 border-wood">
                <Cabinet
                  id={g.id}
                  className="mx-auto block h-auto w-full max-w-[250px] origin-bottom sm:transition-transform sm:group-hover:scale-[1.03]"
                />
              </div>
              <div className="flex flex-col gap-1 pb-2">
                <Facts g={g} />
              </div>
            </li>
          ))}
        </ul>
      </section>
      <Table id="tables" label="Jeux de table" cols="sm:grid-cols-2 lg:grid-cols-4" />
      <Table id="instantanes" label="Jeux instantanés" cols="sm:grid-cols-3 lg:grid-cols-5" />
      <div className="grid gap-12 md:grid-cols-2 md:gap-6">
        <Table id="direct" label="Tables en direct" cols="sm:grid-cols-2" />
        <Table id="poker" label="Poker" cols="sm:grid-cols-2" />
      </div>
    </div>
  );
}
