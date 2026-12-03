'use client';

import {
  ROULETTE_LIVE,
  ROULETTE_LIVE_BET_MS,
  ROULETTE_LIVE_RESULT_MS,
  TRAINING_BALANCE,
  gameById,
  pocketColor,
  type LiveRouletteMine,
  type LiveRouletteView,
} from '@casino/shared';
import { Radio, ShieldCheck, Users } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useCasino } from '@/components/CasinoProvider';
import { ChipPicker } from '@/components/game/ChipPicker';
import { GameFrame } from '@/components/game/GameFrame';
import { LiveChat } from '@/components/game/LiveChat';
import { Tutorial, useTutorial } from '@/components/game/Tutorial';
import { ApiError, request } from '@/lib/api';
import { formatChips } from '@/lib/format';
import { useLiveTable } from '@/lib/live';
import { useReducedMotion } from '@/lib/reduced-motion';
import { sfx } from '@/lib/sound';
import { toastError } from '@/lib/toast';
import { RouletteBoard, RouletteHistory, totalOf, type Bets } from './RouletteBoard';
import { RouletteWheel, pocketAngle } from './RouletteWheel';

const INFO = gameById(ROULETTE_LIVE)!;

interface Settled {
  round: number;
  payout: number;
  balance?: number;
  training?: boolean;
}

const newRequestId = (): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');

const betsOf = (mine: LiveRouletteMine | null): Bets =>
  Object.fromEntries((mine?.bets ?? []).map((b) => [b.key, b.amount]));

/**
 * Roulette en direct : une bille pour toute la table, un tour toutes les ~34 s. L'état arrive par le temps réel ; les
 * mises partent par l'API (rejouables sans double débit). Le gain s'affiche quand la bille s'arrête.
 */
export function LiveRouletteGame() {
  const { me, setWallet } = useCasino();
  const reduced = useReducedMotion();
  const [tuto, setTuto] = useTutorial(ROULETTE_LIVE);
  const [training, setTraining] = useState(false);
  const [trainingLeft, setTrainingLeft] = useState<number | null>(null);
  const [fakeBalance, setFakeBalance] = useState(TRAINING_BALANCE);
  const [chip, setChip] = useState(10);
  const [bets, setBets] = useState<Bets>({});
  const [lastBets, setLastBets] = useState<Bets>({});
  const [sending, setSending] = useState(false);
  const [rotation, setRotation] = useState(0);
  const [spinMs, setSpinMs] = useState(0);
  const [settled, setSettled] = useState<Settled | null>(null);
  const [shown, setShown] = useState<number | null>(null);
  const [, setTick] = useState(0);
  const userId = me?.user?.id ?? null;
  const wallet = useRef(me?.wallet);
  wallet.current = me?.wallet;

  const live = useLiveTable<LiveRouletteView, LiveRouletteMine>(
    ROULETTE_LIVE,
    'roulette:state',
    {
      'roulette:players': (players: LiveRouletteView['players']) =>
        live.setView((v) => (v ? { ...v, players } : v)),
      'roulette:settled': (s: Settled) => setSettled(s),
    },
    userId,
  );
  const { view, mine, setMine } = live;

  // Horloge d'affichage (compte à rebours, arrêt de la bille).
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 250);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!userId) return;
    request<{ trainingLeft: number }>('GET', `/live/${ROULETTE_LIVE}`)
      .then((r) => setTrainingLeft(r.trainingLeft))
      .catch(() => undefined);
  }, [userId]);

  // Nouvelle manche : jetons en attente et résultat précédent effacés.
  const round = view?.round ?? 0;
  useEffect(() => {
    setBets({});
    setMine((m) => (m && m.round !== round ? null : m));
    setSettled((s) => (s && s.round !== round ? null : s));
  }, [round, setMine]);

  // La bille est lancée : elle s'arrête sur la case tirée à la fin de la phase « la bille tourne ».
  const number = view?.phase === 'spinning' ? view.number : null;
  useEffect(() => {
    if (number === null || !view) return;
    const left = view.endsAt - ROULETTE_LIVE_RESULT_MS - live.serverNow();
    const ms = reduced ? 0 : Math.max(0, left);
    setSpinMs(ms);
    const target = -pocketAngle(number);
    setRotation((r) => r + (ms > 1_500 ? 5 * 360 : 0) + ((((target - r) % 360) + 360) % 360));
  }, [number, round]);

  const now = live.serverNow();
  const landed =
    !!view && view.phase === 'spinning' && now >= view.endsAt - ROULETTE_LIVE_RESULT_MS;
  const secondsLeft = view ? Math.max(0, Math.ceil((view.endsAt - now) / 1000)) : 0;
  const bettingOpen = !!view && view.phase === 'betting' && secondsLeft > 0;

  // Bille arrêtée : gain, solde, son (une fois par manche).
  useEffect(() => {
    if (!landed || shown === round) return;
    setShown(round);
    const myPayout = settled?.round === round ? settled.payout : null;
    if (settled?.round === round) {
      if (settled.training) setFakeBalance((b) => b + settled.payout);
      else if (settled.balance !== undefined && wallet.current)
        setWallet({ ...wallet.current, balance: settled.balance });
    }
    if (mine && mine.round === round) {
      if ((myPayout ?? 0) >= mine.stake * 10) sfx.bigWin();
      else if ((myPayout ?? 0) > 0) sfx.win();
      else sfx.lose();
      if (mine.training && !trainingLeft) setTraining(false);
    }
  }, [landed, round, shown, settled, mine, setWallet, trainingLeft]);

  const canPlay = me?.user?.kind === 'profile';
  const balance = training ? fakeBalance : (me?.wallet?.balance ?? 0);
  const stake = totalOf(bets);
  const placed = mine && mine.round === round ? mine : null;
  const max = Math.min(INFO.maxBet! - (placed?.stake ?? 0), balance);
  const trainingLocked = !!placed && placed.training !== training;
  const blocked = !!me?.responsible?.block;
  const add = (key: string) => {
    if (!bettingOpen || stake + chip > max) return;
    sfx.chip();
    setBets((b) => ({ ...b, [key]: (b[key] ?? 0) + chip }));
  };

  const submit = async () => {
    if (!stake || sending || !view) return;
    setSending(true);
    const body = {
      requestId: newRequestId(),
      round: view.round,
      bet: { bets: Object.entries(bets).map(([key, amount]) => ({ key, amount })) },
      ...(training ? { training: true } : {}),
    };
    const path = `/live/${ROULETTE_LIVE}/bet`;
    type Res = { mine: LiveRouletteMine; balance: number; trainingLeft?: number };
    try {
      let res: Res;
      try {
        res = await request<Res>('POST', path, body);
      } catch (e) {
        // Réponse perdue : la même requête rejouée ne débite pas deux fois.
        if (e instanceof ApiError && e.status === 0) res = await request<Res>('POST', path, body);
        else throw e;
      }
      setMine(res.mine);
      setLastBets(betsOf(res.mine));
      setBets({});
      if (training) {
        setFakeBalance((b) => b - stake);
        setTrainingLeft(res.trainingLeft ?? 0);
      } else if (wallet.current) setWallet({ ...wallet.current, balance: res.balance });
    } catch (e) {
      toastError(e);
    } finally {
      setSending(false);
    }
  };

  // Tant que la bille tourne, le numéro (déjà dans l'historique et la manche révélée) n'est pas montré.
  const hiding = !!view && view.phase === 'spinning' && !landed;
  const history = (hiding ? view.history.slice(1) : view?.history) ?? [];
  const previous = hiding ? null : (view?.previous ?? null);
  const myPayout = settled?.round === round ? settled.payout : (placed?.payout ?? null);
  const status = !view
    ? 'Connexion à la table…'
    : bettingOpen
      ? `Faites vos jeux : ${secondsLeft} s`
      : !landed
        ? 'Rien ne va plus : la bille tourne…'
        : `${view.number} ${pocketColor(view.number!)}`;

  const tutorialSteps = [
    {
      text: 'Bienvenue à la roulette en direct ! Ici, une seule bille pour tous les joueurs : un tour toutes les 30 secondes environ, dont 20 secondes pour miser.',
    },
    {
      text: 'Choisis un jeton, pose-le sur le tapis, puis touche « Miser » avant la fin du compte à rebours. Tu peux miser plusieurs fois dans le même tour.',
      done: !!placed,
    },
    {
      text: 'Rien ne va plus : la bille tourne. Ton gain s’affiche quand elle s’arrête.',
      done: !!placed && landed,
    },
    {
      text: 'Le salon, en bas, sert à discuter avec la table. Chaque tour se vérifie sur la page « Vérifier » avec son numéro de manche.',
    },
  ];

  return (
    <GameFrame
      gameId={ROULETTE_LIVE}
      balance={balance}
      training={training}
      trainingLeft={canPlay ? trainingLeft : 0}
      onTraining={(t) => {
        if (t) setFakeBalance(TRAINING_BALANCE);
        setTraining(t);
      }}
      onTutorial={() => setTuto(true)}
      lastFair={null}
      rules={<LiveRouletteRules />}
    >
      <Tutorial steps={tutorialSteps} open={tuto} onClose={() => setTuto(false)} />
      {!canPlay && (
        <p className="card-sm bg-banana p-3 font-medium">
          Les tables en direct sont réservées aux profils glsc.fr. Tu peux regarder la partie ; pour
          miser et discuter,{' '}
          {me?.glsc ? (
            <a className="font-bold underline" href={me.glsc.profileUrl}>
              connecte-toi à ton profil
            </a>
          ) : (
            'connecte-toi à ton profil glsc.fr'
          )}{' '}
          puis reviens ici.
        </p>
      )}
      <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <div className="flex flex-col gap-3">
          <div
            className={`card-sm flex items-center gap-2 p-3 font-display text-lg font-bold ${
              bettingOpen ? 'bg-mint' : landed ? 'bg-banana' : 'bg-white'
            }`}
            role="status"
            aria-live="polite"
            data-testid="live-status"
          >
            <Radio className="h-5 w-5 shrink-0" strokeWidth={3} aria-hidden />
            <span className="mr-auto">{status}</span>
            {!live.connected && view && <span className="text-sm">reconnexion…</span>}
          </div>
          {bettingOpen && (
            <div
              className="h-2 overflow-hidden rounded-full border-2 border-ink bg-white"
              aria-hidden
            >
              <div
                className="h-full bg-ink transition-[width] duration-200"
                style={{
                  width: `${Math.min(100, ((view.endsAt - now) / ROULETTE_LIVE_BET_MS) * 100)}%`,
                }}
              />
            </div>
          )}
          <div className="felt p-4">
            <RouletteWheel
              rotation={rotation}
              durationMs={spinMs}
              result={landed ? (view?.number ?? null) : null}
            />
          </div>
          <div aria-live="polite" className="min-h-14">
            {landed && placed && (
              <p
                className={`card-sm p-3 text-center font-display text-lg font-bold ${
                  (myPayout ?? 0) > 0 ? 'bg-mint' : 'bg-white'
                }`}
              >
                {placed.training ? 'Entraînement · ' : ''}
                {(myPayout ?? 0) > 0
                  ? `gagné ${formatChips(myPayout!)} (${myPayout! - placed.stake >= 0 ? '+' : '−'}${formatChips(Math.abs(myPayout! - placed.stake))})`
                  : 'perdu'}
              </p>
            )}
          </div>
          <RouletteHistory history={history} />
          <section aria-labelledby="players-t">
            <h2 id="players-t" className="mb-1 flex items-center gap-1 text-sm font-bold">
              <Users className="h-4 w-4" strokeWidth={3} aria-hidden /> Mises de la table
            </h2>
            {view?.players.length ? (
              <ul className="flex flex-wrap gap-1 text-sm">
                {view.players.map((p, i) => (
                  <li key={i} className="card-sm bg-white px-2 py-1">
                    {p.name} · {formatChips(p.total)}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm">Personne n’a encore misé ce tour.</p>
            )}
          </section>
          {view && (
            <p className="flex flex-wrap items-center gap-2 text-xs">
              <ShieldCheck className="h-4 w-4" strokeWidth={3} aria-hidden />
              Manche n° {view.round}, empreinte{' '}
              <span className="break-all font-mono">{view.serverHash.slice(0, 16)}…</span>
              {previous && (
                <Link
                  className="font-bold underline"
                  href={`/verifier?jeu=${ROULETTE_LIVE}&manche=${previous.round}&serveur=${previous.serverSeed}${previous.round === view.round ? `&empreinte=${view.serverHash}` : ''}`}
                >
                  Vérifier la manche n° {previous.round}
                </Link>
              )}
            </p>
          )}
        </div>

        <div className="flex flex-col gap-3">
          <ChipPicker value={chip} onChange={setChip} max={INFO.maxBet!} />
          <RouletteBoard
            bets={bets}
            placed={betsOf(placed)}
            chip={chip}
            disabled={!bettingOpen || !canPlay}
            pocket={landed ? (view?.number ?? null) : null}
            onAdd={add}
          />
          {placed && (
            <p className="text-sm font-medium" data-testid="live-placed">
              {placed.training ? 'Mise d’entraînement' : 'Misé ce tour'} :{' '}
              {formatChips(placed.stake)}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn"
              disabled={!stake || sending}
              onClick={() => setBets({})}
            >
              Effacer
            </button>
            <button
              type="button"
              className="btn"
              disabled={!bettingOpen || !!stake || !totalOf(lastBets) || totalOf(lastBets) > max}
              onClick={() => setBets(lastBets)}
            >
              Rejouer la mise
            </button>
            <button
              type="button"
              className="btn btn-ink ml-auto"
              disabled={
                !canPlay ||
                !bettingOpen ||
                sending ||
                !stake ||
                stake > max ||
                blocked ||
                trainingLocked ||
                (training && !!placed)
              }
              onClick={() => void submit()}
            >
              Miser · {formatChips(stake)}
            </button>
          </div>
          {trainingLocked && (
            <p className="text-sm">
              {placed.training
                ? 'Ce tour se joue en entraînement.'
                : 'Tu as déjà misé de vrais jetons ce tour.'}
            </p>
          )}
        </div>
      </div>
      <LiveChat messages={live.chat} canChat={canPlay} onSend={live.sendChat} />
    </GameFrame>
  );
}

function LiveRouletteRules() {
  return (
    <>
      <p>
        Roulette européenne (37 cases, un seul zéro), jouée en direct : une seule bille pour tous
        les joueurs de la table. Chaque tour dure environ 34 secondes : 20 secondes pour miser, 9
        secondes de rotation, 5 secondes pour le résultat.
      </p>
      <ul>
        <li>Plein (1 numéro) : 35 contre 1 ; cheval : 17 contre 1 ; transversale : 11 contre 1</li>
        <li>Carré : 8 contre 1 ; sixain : 5 contre 1 ; colonne ou douzaine : 2 contre 1</li>
        <li>Rouge, noir, pair, impair, 1-18, 19-36 : 1 contre 1 (perdues sur le zéro)</li>
        <li>
          Plusieurs mises possibles dans le même tour, jusqu’à {formatChips(INFO.maxBet!)} jetons au
          total.
        </li>
        <li>Réservée aux profils glsc.fr ; les invités peuvent regarder.</li>
      </ul>
      <p>
        Équité : l’empreinte de la graine du serveur est publiée à l’ouverture des mises, la graine
        est révélée au tirage. Le numéro se recalcule sur{' '}
        <a className="font-bold underline" href={`/verifier?jeu=${ROULETTE_LIVE}`}>
          la page Vérifier
        </a>{' '}
        avec le numéro de manche (graine client « roulette-live-numéro », nonce 0). Si le serveur
        s’arrête avant un tirage, la manche est annulée et les mises sont remboursées.
      </p>
    </>
  );
}
