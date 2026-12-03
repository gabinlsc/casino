'use client';

import {
  GAMES,
  type BoardId,
  type BoardRow,
  type BoardView,
  type HitMetric,
  type SeasonView,
} from '@casino/shared';
import { Trophy, UserRound } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useCasino } from '@/components/CasinoProvider';
import { fetchBoard, fetchSeasons } from '@/lib/api';
import { formatChips } from '@/lib/format';

type Tab = BoardId | 'palmares';

const TABS: { id: Tab; label: string; help: string }[] = [
  {
    id: 'fortune',
    label: 'Fortune',
    help: 'Solde + jetons en jeu. Saison du mois : tout le monde repart à 5 000 le 1er.',
  },
  {
    id: 'semaine',
    label: 'Semaine',
    help: 'Gain net de la semaine (depuis lundi, heure de Paris), tous jeux.',
  },
  { id: 'jeu', label: 'Par jeu', help: 'Gain net du mois sur un jeu.' },
  {
    id: 'coup',
    label: 'Plus gros coup',
    help: 'Le plus beau gain en une partie, depuis toujours (hors poker).',
  },
  {
    id: 'poker-cash',
    label: 'Poker : tables',
    help: 'Jetons gagnés aux tables de poker ce mois-ci (à la sortie de table).',
  },
  { id: 'poker-sng', label: 'Sit & Go', help: 'Victoires ce mois-ci, puis deuxièmes places.' },
  {
    id: 'palmares',
    label: 'Palmarès',
    help: 'Les 10 premiers de la Fortune à la fin de chaque saison.',
  },
];

/** Jeux classés « par jeu » et « plus gros coup » (le poker a ses onglets). */
const SOLO = GAMES.filter((g) => g.ready && !g.id.startsWith('poker'));

const MONTH = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const monthName = (m: string) => MONTH.format(new Date(`${m}-15T00:00:00Z`));

function valueText(board: BoardId, metric: HitMetric | null, v: number): string {
  if (board === 'coup' && metric === 'mult')
    return `×${v.toLocaleString('fr-FR', { maximumFractionDigits: 2 })}`;
  if (board === 'poker-sng') return `${v} victoire${v > 1 ? 's' : ''}`;
  if (board === 'fortune' || board === 'coup') return formatChips(v);
  return `${v > 0 ? '+' : v < 0 ? '−' : ''}${formatChips(Math.abs(v))}`;
}

function Rows({
  rows,
  text,
  me,
}: {
  rows: BoardRow[];
  text: (v: number) => string;
  me?: BoardRow | null;
}) {
  if (!rows.length)
    return <p className="card-sm p-3 font-medium">Personne n’est encore classé ici.</p>;
  return (
    <ol className="card flex flex-col divide-y-2 divide-ink/10 p-0" data-testid="board-rows">
      {rows.map((r, i) => {
        const mine = !!me && r.rank === me.rank && r.name === me.name;
        return (
          <li
            key={`${i}-${r.name}`}
            className={`flex items-center gap-3 px-3 py-2 ${mine ? 'bg-banana' : ''}`}
            aria-current={mine ? 'true' : undefined}
          >
            <span className="w-8 shrink-0 text-right font-display text-lg font-bold">{r.rank}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-bold">
                {r.name}
                {mine ? ' (toi)' : ''}
              </span>
              {r.detail && <span className="block text-sm text-ink/80">{r.detail}</span>}
            </span>
            <span className="shrink-0 font-display font-bold">{text(r.value)}</span>
          </li>
        );
      })}
    </ol>
  );
}

export function Leaderboards() {
  const { me } = useCasino();
  const [tab, setTab] = useState<Tab>('fortune');
  const [game, setGame] = useState(SOLO[0]!.id);
  const [hitGame, setHitGame] = useState('');
  const [metric, setMetric] = useState<HitMetric>('mult');
  const [view, setView] = useState<BoardView | null>(null);
  const [seasons, setSeasons] = useState<SeasonView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const userId = me?.user?.id;

  useEffect(() => {
    let live = true;
    setError(null);
    setView(null);
    const load =
      tab === 'palmares'
        ? fetchSeasons().then((r) => live && setSeasons(r.seasons))
        : fetchBoard(
            tab,
            tab === 'jeu' ? { game } : tab === 'coup' ? { game: hitGame, metric } : {},
          ).then((v) => live && setView(v));
    load.catch((e: unknown) => live && setError(e instanceof Error ? e.message : 'Erreur'));
    return () => {
      live = false;
    };
  }, [tab, game, hitGame, metric, userId]);

  const info = TABS.find((t) => t.id === tab)!;
  const isProfile = me?.user?.kind === 'profile';
  return (
    <div className="flex flex-col gap-4">
      {me && !isProfile && (
        <p className="card-sm flex flex-wrap items-center gap-2 bg-sky p-3 font-medium">
          <UserRound className="h-5 w-5 shrink-0" strokeWidth={3} aria-hidden />
          <span className="min-w-0 flex-1">
            Seuls les profils glsc.fr sont classés. Crée ton profil (gratuit) pour apparaître ici.
          </span>
          {me.glsc && (
            <a
              className="btn btn-ink"
              href={me.glsc.profileUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              Créer mon profil
            </a>
          )}
        </p>
      )}
      <div role="tablist" aria-label="Classements" className="flex flex-wrap gap-2">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={t.id === tab}
            aria-controls="board-panel"
            className={`btn !min-h-10 !px-3 !py-1 ${t.id === tab ? 'btn-ink' : ''}`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>
      <section
        id="board-panel"
        role="tabpanel"
        aria-labelledby={`tab-${tab}`}
        className="flex flex-col gap-3"
      >
        <p className="font-medium">{info.help}</p>
        {tab === 'jeu' && (
          <label className="flex flex-wrap items-center gap-2 font-bold">
            Jeu
            <select
              className="field !w-auto"
              value={game}
              onChange={(e) => setGame(e.target.value)}
            >
              {SOLO.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {tab === 'coup' && (
          <div className="flex flex-wrap items-center gap-3">
            <div role="radiogroup" aria-label="Mesure" className="flex gap-2">
              {(
                [
                  ['mult', 'Multiplicateur'],
                  ['chips', 'Jetons gagnés'],
                ] as const
              ).map(([m, l]) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={metric === m}
                  className={`btn !min-h-10 !px-3 !py-1 ${metric === m ? 'btn-banana' : ''}`}
                  onClick={() => setMetric(m)}
                >
                  {l}
                </button>
              ))}
            </div>
            <label className="flex flex-wrap items-center gap-2 font-bold">
              Jeu
              <select
                className="field !w-auto"
                value={hitGame}
                onChange={(e) => setHitGame(e.target.value)}
              >
                <option value="">Tous les jeux</option>
                {SOLO.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}

        {error && <p className="card-sm bg-coral p-3 font-bold">{error}</p>}

        {tab === 'palmares' ? (
          !seasons ? (
            !error && <p>Chargement…</p>
          ) : seasons.length === 0 ? (
            <p className="card-sm p-3 font-medium">
              Aucune saison terminée pour l’instant : le premier palmarès sera publié le 1er du mois
              prochain.
            </p>
          ) : (
            seasons.map((s) => (
              <section
                key={s.month}
                className="flex flex-col gap-2"
                aria-label={`Saison ${monthName(s.month)}`}
              >
                <h2 className="text-xl capitalize">{monthName(s.month)}</h2>
                <Rows rows={s.rows} text={(v) => formatChips(v)} />
              </section>
            ))
          )
        ) : !view ? (
          !error && <p>Chargement…</p>
        ) : (
          <>
            <p
              className="card-sm flex items-center gap-2 bg-banana p-3 font-bold"
              data-testid="my-rank"
            >
              <Trophy className="h-5 w-5 shrink-0" strokeWidth={3} aria-hidden />
              {view.me
                ? `Ton rang dans cet onglet : ${view.me.rank}${view.me.rank === 1 ? 'er' : 'e'} sur ${view.total} (${valueText(view.board, view.metric, view.me.value)})`
                : isProfile
                  ? 'Tu n’es pas encore classé dans cet onglet.'
                  : `${view.total} profil${view.total > 1 ? 's' : ''} classé${view.total > 1 ? 's' : ''}.`}
            </p>
            <Rows
              rows={view.rows}
              me={view.me}
              text={(v) => valueText(view.board, view.metric, v)}
            />
          </>
        )}
      </section>
    </div>
  );
}
