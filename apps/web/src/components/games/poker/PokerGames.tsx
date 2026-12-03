'use client';

import {
  CASH_TABLES,
  POKER_CASH,
  POKER_SNG,
  SNG_BUY_IN,
  SNG_LEVEL_MS,
  SNG_LEVELS,
  SNG_STACK,
  sngPrizes,
  type PokerView,
  type SngLobby,
} from '@casino/shared';
import { Trophy, Users } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useCasino } from '@/components/CasinoProvider';
import { GameFrame } from '@/components/game/GameFrame';
import { Tutorial, useTutorial } from '@/components/game/Tutorial';
import { request } from '@/lib/api';
import { formatChips } from '@/lib/format';
import { toastError } from '@/lib/toast';
import { PokerLiveTable, newRequestId } from './PokerLiveTable';
import { PokerPractice } from './PokerPractice';

interface Lobby {
  cash: PokerView[];
  sng: SngLobby;
  training: Record<string, number> | null;
}

/** Salle du poker : état des tables et des tournois, relu toutes les 3 secondes. */
function useLobby(identity: string | null) {
  const [lobby, setLobby] = useState<Lobby | null>(null);
  const load = useCallback(
    () =>
      request<Lobby>('GET', '/poker')
        .then(setLobby)
        .catch(() => undefined),
    [],
  );
  useEffect(() => {
    void load();
    const t = setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, 3_000);
    return () => clearInterval(t);
  }, [load, identity]);
  return { lobby, setLobby, load };
}

function ProfileOnly() {
  const { me } = useCasino();
  return (
    <p className="card-sm bg-banana p-3 font-medium">
      Le poker se joue entre profils glsc.fr. Tu peux regarder les tables et t’entraîner contre des
      robots ; pour t’asseoir et discuter,{' '}
      {me?.glsc ? (
        <a className="font-bold underline" href={me.glsc.profileUrl}>
          connecte-toi à ton profil
        </a>
      ) : (
        'connecte-toi à ton profil glsc.fr'
      )}{' '}
      puis reviens ici.
    </p>
  );
}

const TUTORIAL = [
  {
    text: 'Bienvenue au Texas Hold’em sans limite ! Chacun reçoit 2 cartes privées ; 5 cartes communes arrivent au milieu (flop, tournant, rivière). La meilleure main de 5 cartes gagne le pot.',
  },
  {
    text: 'À ton tour, tu peux te coucher, parler (si personne n’a misé), suivre, miser ou relancer : le curseur choisit le montant, jusqu’à tapis.',
  },
  {
    text: 'Tu as 20 secondes par décision. Sans réponse, tu parles si c’est possible, sinon tu te couches.',
  },
  {
    text: 'Pour t’exercer, coche « Entraînement » : 5 mains gratuites contre des robots, sans aucun jeton en jeu.',
  },
];

export function PokerCashGame() {
  const { me } = useCasino();
  const [tuto, setTuto] = useTutorial(POKER_CASH);
  const [training, setTraining] = useState(false);
  const [left, setLeft] = useState<number | null>(null);
  const [practiceStack, setPracticeStack] = useState(0);
  const [tableId, setTableId] = useState<string>(CASH_TABLES[0].id);
  const userId = me?.user?.id ?? null;
  const { lobby } = useLobby(userId);
  const canPlay = me?.user?.kind === 'profile';
  const trainingLeft = left ?? lobby?.training?.[POKER_CASH] ?? null;
  const cfg = CASH_TABLES.find((t) => t.id === tableId)!;

  return (
    <GameFrame
      gameId={POKER_CASH}
      balance={training ? practiceStack : (me?.wallet?.balance ?? 0)}
      training={training}
      trainingLeft={trainingLeft}
      onTraining={setTraining}
      onTutorial={() => setTuto(true)}
      lastFair={null}
      rules={<PokerRules kind="cash" />}
    >
      <Tutorial steps={TUTORIAL} open={tuto} onClose={() => setTuto(false)} />
      {training ? (
        <PokerPractice
          game={POKER_CASH}
          blinds={{ small: cfg.small, big: cfg.big }}
          stack={cfg.minBuyIn * 2}
          trainingLeft={trainingLeft}
          onTrainingLeft={setLeft}
          playerName={me?.user?.name ?? 'Toi'}
          onStack={setPracticeStack}
        />
      ) : (
        <>
          {!canPlay && <ProfileOnly />}
          <div className="grid grid-cols-3 gap-2" role="tablist" aria-label="Tables">
            {CASH_TABLES.map((t) => {
              const v = lobby?.cash.find((c) => c.table === t.id);
              const players = v?.seats.filter(Boolean).length ?? 0;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={t.id === tableId}
                  className={`card-sm flex min-w-0 flex-col items-start p-2 text-left sm:p-3 ${
                    t.id === tableId ? 'bg-sky' : 'bg-white'
                  }`}
                  onClick={() => setTableId(t.id)}
                >
                  <span className="font-display font-bold sm:text-lg">{t.name}</span>
                  <span className="flex flex-wrap items-center gap-1 text-sm font-medium">
                    <Users className="h-4 w-4" strokeWidth={3} aria-hidden />
                    {players}/6
                    <span className="hidden sm:inline">
                      · cave {formatChips(t.minBuyIn)} à {formatChips(t.maxBuyIn)}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
          <PokerLiveTable key={tableId} tableId={tableId} canPlay={canPlay} />
        </>
      )}
    </GameFrame>
  );
}

export function PokerSngGame() {
  const { me, setWallet } = useCasino();
  const [tuto, setTuto] = useTutorial(POKER_SNG);
  const [training, setTraining] = useState(false);
  const [left, setLeft] = useState<number | null>(null);
  const [practiceStack, setPracticeStack] = useState(0);
  const [watching, setWatching] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [, setTick] = useState(0);
  const userId = me?.user?.id ?? null;
  const { lobby, setLobby } = useLobby(userId);
  const canPlay = me?.user?.kind === 'profile';
  const trainingLeft = left ?? lobby?.training?.[POKER_SNG] ?? null;
  const sng = lobby?.sng;
  const mine = sng?.mine ?? null;
  const blocked = !!me?.responsible?.block;

  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 1_000);
    return () => clearInterval(t);
  }, []);
  // Mon tournoi a commencé : on rejoint sa table (et on y reste jusqu'au retour volontaire à la salle).
  useEffect(() => {
    if (mine?.status === 'playing') setWatching(mine.id);
  }, [mine?.status, mine?.id]);

  const call = async (path: string, body: object = {}) => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await request<{ lobby: SngLobby; balance: number }>('POST', path, body);
      setLobby((l) => (l ? { ...l, sng: res.lobby } : l));
      if (me?.wallet) setWallet({ ...me.wallet, balance: res.balance });
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  };

  const forming = sng?.forming;

  return (
    <GameFrame
      gameId={POKER_SNG}
      balance={training ? practiceStack : (me?.wallet?.balance ?? 0)}
      training={training}
      trainingLeft={trainingLeft}
      onTraining={setTraining}
      onTutorial={() => setTuto(true)}
      lastFair={null}
      rules={<PokerRules kind="sng" />}
    >
      <Tutorial steps={TUTORIAL} open={tuto} onClose={() => setTuto(false)} />
      {training ? (
        <PokerPractice
          game={POKER_SNG}
          blinds={{ small: SNG_LEVELS[0][0], big: SNG_LEVELS[0][1] }}
          stack={SNG_STACK}
          trainingLeft={trainingLeft}
          onTrainingLeft={setLeft}
          playerName={me?.user?.name ?? 'Toi'}
          onStack={setPracticeStack}
        />
      ) : watching ? (
        <>
          <button
            type="button"
            className="btn self-start"
            onClick={() => setWatching(null)}
            disabled={mine?.status === 'playing' && mine.id === watching}
          >
            Retour à la salle
          </button>
          <PokerLiveTable key={watching} tableId={watching} canPlay={canPlay} />
        </>
      ) : (
        <>
          {!canPlay && <ProfileOnly />}
          <section className="card bg-white p-4" aria-labelledby="sng-forming">
            <h2 id="sng-forming" className="mb-2 flex items-center gap-2 text-2xl">
              <Trophy className="h-6 w-6" strokeWidth={3} aria-hidden /> Prochain tournoi
            </h2>
            <p className="font-medium" role="status" aria-live="polite" data-testid="sng-status">
              {!forming
                ? 'Aucun inscrit pour l’instant : inscris-toi pour lancer le prochain tournoi.'
                : `${forming.players.length} inscrit${forming.players.length > 1 ? 's' : ''} sur 6 · départ dès que la table est pleine`}
            </p>
            {forming && forming.players.length > 0 && (
              <ul className="my-2 flex flex-wrap gap-2" aria-label="Inscrits">
                {forming.players.map((n, i) => (
                  <li
                    key={`${i}-${n}`}
                    className="rounded-full border-2 border-ink bg-mint px-3 font-bold"
                  >
                    {n}
                  </li>
                ))}
              </ul>
            )}
            {canPlay &&
              (mine?.status === 'registered' ? (
                <button
                  type="button"
                  className="btn"
                  disabled={busy}
                  onClick={() => void call(`/poker/${POKER_SNG}/unregister`)}
                >
                  Me désinscrire (inscription rendue)
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-banana"
                  disabled={busy || blocked || !!mine || (me?.wallet?.balance ?? 0) < SNG_BUY_IN}
                  onClick={() =>
                    void call(`/poker/${POKER_SNG}/register`, { requestId: newRequestId() })
                  }
                >
                  M’inscrire · {formatChips(SNG_BUY_IN)}
                </button>
              ))}
          </section>
          <section className="card bg-white p-4" aria-labelledby="sng-running">
            <h2 id="sng-running" className="mb-2 text-2xl">
              Tournois en cours
            </h2>
            {sng?.running.length ? (
              <ul className="flex flex-col gap-2">
                {sng.running.map((t) => (
                  <li key={t.id} className="flex flex-wrap items-center gap-2">
                    <span className="mr-auto font-medium">
                      Sit & Go {t.id.slice(-4)} · {t.players} joueur{t.players > 1 ? 's' : ''} ·
                      niveau {t.level}
                    </span>
                    <button
                      type="button"
                      className="btn !min-h-9 !py-1"
                      onClick={() => setWatching(t.id)}
                    >
                      Regarder
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="font-medium">Aucun tournoi en cours.</p>
            )}
          </section>
        </>
      )}
    </GameFrame>
  );
}

function PokerRules({ kind }: { kind: 'cash' | 'sng' }) {
  return (
    <>
      <p>
        Texas Hold’em sans limite, jusqu’à 6 joueurs par table, entre profils glsc.fr (les invités
        peuvent regarder et s’entraîner). Le casino ne prend aucune commission : les jetons ne font
        que changer de mains.
      </p>
      <ul>
        <li>
          Chacun reçoit 2 cartes privées ; 5 cartes communes : le flop (3), le tournant, la rivière.
          La meilleure main de 5 cartes parmi les 7 gagne. Couleurs sans hiérarchie ; un pot partagé
          à égalité, le jeton indivisible au premier joueur après le donneur.
        </li>
        <li>
          Le donneur (D) tourne à chaque main ; à deux, il paie la petite blind et parle le premier
          avant le flop.
        </li>
        <li>
          Relance minimale : la dernière relance complète. Un tapis inférieur à une relance complète
          ne rouvre pas les enchères pour ceux qui ont déjà parlé. Pots annexes pour les tapis.
        </li>
        <li>
          20 secondes par décision, puis une réserve de temps (30 s au plus, rechargée de 5 s à
          chaque main). Sans réponse, tu parles si c’est possible, sinon tu te couches. Si ta
          connexion tombe, tu parles ou te couches d’office à ton tour ; en revenant, tu retrouves
          ta place.
        </li>
        <li>
          Anti-collusion : deux comptes de la même connexion ne peuvent pas jouer à la même table.
          Les pertes répétées au profit d’un même adversaire (« chip dumping ») sont signalées et
          examinées.
        </li>
        {kind === 'cash' ? (
          <>
            <li>
              Trois tables :{' '}
              {CASH_TABLES.map(
                (t) =>
                  `${formatChips(t.small)}/${formatChips(t.big)} (cave de ${formatChips(t.minBuyIn)} à ${formatChips(t.maxBuyIn)})`,
              ).join(', ')}
              . La cave est prélevée sur ton solde ; tu récupères ton tapis en te levant, quand tu
              veux. Recave possible entre deux mains, jusqu’à la cave maximale.
            </li>
            <li>« Pause » : tu gardes ta place et ton tapis, sans recevoir de cartes.</li>
            <li>
              Deux décisions manquées d’affilée : tu es levé de la table à la fin de la main, avec
              ton tapis.
            </li>
          </>
        ) : (
          <>
            <li>
              Inscription {formatChips(SNG_BUY_IN)} jetons, {formatChips(SNG_STACK)} jetons de
              tournoi chacun. Départ quand les 6 places sont prises. Désinscription possible avant
              le départ.
            </li>
            <li>
              Blinds de {SNG_LEVELS[0][0]}/{SNG_LEVELS[0][1]}, en hausse toutes les{' '}
              {SNG_LEVEL_MS / 60_000} minutes.
            </li>
            <li>
              Prix : toutes les inscriptions sont redistribuées,{' '}
              {`65 % au 1er (${formatChips(sngPrizes()[0]!)}) et 35 % au 2e (${formatChips(sngPrizes()[1]!)}).`}
              Éliminés dans la même main : la meilleure place va au plus gros tapis de départ.
            </li>
            <li>
              Sans réponse, tu es « absent » : tu paies tes blinds et passes la main jusqu’à « Je
              reviens ».
            </li>
          </>
        )}
      </ul>
      <p>
        Équité : chaque main est mélangée à partir d’une graine dont l’empreinte est publiée avant
        la donne et révélée à la fin. Le paquet se recalcule sur{' '}
        <a
          className="font-bold underline"
          href={`/verifier?jeu=${kind === 'cash' ? POKER_CASH : POKER_SNG}`}
        >
          la page Vérifier
        </a>{' '}
        avec le numéro de main. Tes cartes privées ne sont envoyées qu’à toi, sauf à l’abattage. Si
        le serveur s’arrête en pleine main, elle est annulée : chacun récupère son tapis du début de
        la main (tournoi : inscriptions rendues).
      </p>
    </>
  );
}
