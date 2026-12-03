'use client';

import {
  BJL_ACTIONS,
  BJL_TURN_MS,
  BJ_ACTION_LABELS,
  BLACKJACK_LIVE,
  TRAINING_BALANCE,
  gameById,
  type BjAction,
  type BjResult,
  type LiveBjMine,
  type LiveBjSeatView,
  type LiveBlackjackView,
} from '@casino/shared';
import { Radio, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useCasino } from '@/components/CasinoProvider';
import { ChipPicker } from '@/components/game/ChipPicker';
import { GameFrame } from '@/components/game/GameFrame';
import { LiveChat } from '@/components/game/LiveChat';
import { PlayingCard } from '@/components/game/PlayingCard';
import { Tutorial, useTutorial } from '@/components/game/Tutorial';
import { ApiError, request } from '@/lib/api';
import { formatChips } from '@/lib/format';
import { useLiveTable } from '@/lib/live';
import { useReducedMotion } from '@/lib/reduced-motion';
import { sfx } from '@/lib/sound';
import { toastError } from '@/lib/toast';

const INFO = gameById(BLACKJACK_LIVE)!;
const RESULT: Record<BjResult, { label: string; bg: string }> = {
  blackjack: { label: 'Blackjack !', bg: 'bg-banana' },
  win: { label: 'Gagné', bg: 'bg-mint' },
  push: { label: 'Égalité', bg: 'bg-sky' },
  lose: { label: 'Perdu', bg: 'bg-white' },
  bust: { label: 'Sauté', bg: 'bg-coral' },
};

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

/**
 * Blackjack en direct : 5 places face à la banque. On s'assoit pendant les mises, puis chaque place joue à son tour
 * (15 s par décision). L'état arrive par le temps réel ; mises et décisions partent par l'API.
 */
export function LiveBlackjackGame() {
  const { me, setWallet } = useCasino();
  const reduced = useReducedMotion();
  const [tuto, setTuto] = useTutorial(BLACKJACK_LIVE);
  const [training, setTraining] = useState(false);
  const [trainingLeft, setTrainingLeft] = useState<number | null>(null);
  const [fakeBalance, setFakeBalance] = useState(TRAINING_BALANCE);
  const [chip, setChip] = useState(50);
  const [bet, setBet] = useState(0);
  const [lastBet, setLastBet] = useState(0);
  const [busy, setBusy] = useState(false);
  const [settled, setSettled] = useState<Settled | null>(null);
  const [shown, setShown] = useState<number | null>(null);
  const [, setTick] = useState(0);
  const userId = me?.user?.id ?? null;
  const wallet = useRef(me?.wallet);
  wallet.current = me?.wallet;

  const live = useLiveTable<LiveBlackjackView, LiveBjMine>(
    BLACKJACK_LIVE,
    'blackjack:state',
    { 'blackjack:settled': (s: Settled) => setSettled(s) },
    userId,
  );
  const { view, mine, setMine } = live;

  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 250);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!userId) return;
    request<{ trainingLeft: number }>('GET', `/live/${BLACKJACK_LIVE}`)
      .then((r) => setTrainingLeft(r.trainingLeft))
      .catch(() => undefined);
  }, [userId]);

  const round = view?.round ?? 0;
  useEffect(() => {
    setMine((m) => (m && m.round !== round ? null : m));
    setSettled((s) => (s && s.round !== round ? null : s));
  }, [round, setMine]);

  const placed = mine && mine.round === round ? mine : null;
  const mySeat: LiveBjSeatView | null = placed ? (view?.seats[placed.seat] ?? null) : null;

  // Manche finie : solde, son (une fois par manche).
  useEffect(() => {
    if (view?.phase !== 'done' || shown === round || !placed || settled?.round !== round) return;
    setShown(round);
    if (settled.training) setFakeBalance((b) => b + settled.payout);
    else if (settled.balance !== undefined && wallet.current)
      setWallet({ ...wallet.current, balance: settled.balance });
    const staked = mySeat?.bet ?? 0;
    if (settled.payout > staked) sfx.win();
    else if (settled.payout < staked) sfx.lose();
    if (placed.training && !trainingLeft) setTraining(false);
  }, [view?.phase, round, shown, placed, settled, mySeat, setWallet, trainingLeft]);

  const canPlay = me?.user?.kind === 'profile';
  const balance = training ? fakeBalance : (me?.wallet?.balance ?? 0);
  const max = Math.min(INFO.maxBet!, balance);
  const now = live.serverNow();
  const secondsLeft = view ? Math.max(0, Math.ceil((view.endsAt - now) / 1000)) : 0;
  const betting = view?.phase === 'betting' && secondsLeft > 0;
  const myTurn = !!placed && view?.phase === 'playing' && view.turn === placed.seat;
  const blocked = !!me?.responsible?.block;

  const sit = async (seat: number) => {
    if (!view || !bet || busy) return;
    setBusy(true);
    const body = {
      requestId: newRequestId(),
      round: view.round,
      seat,
      amount: bet,
      ...(training ? { training: true } : {}),
    };
    const path = `/live/${BLACKJACK_LIVE}/sit`;
    type Res = { mine: LiveBjMine; balance: number; trainingLeft?: number };
    try {
      let res: Res;
      try {
        res = await request<Res>('POST', path, body);
      } catch (e) {
        if (e instanceof ApiError && e.status === 0) res = await request<Res>('POST', path, body);
        else throw e;
      }
      sfx.chip();
      setMine(res.mine);
      setLastBet(bet);
      setBet(0);
      if (training) {
        setFakeBalance((b) => b - body.amount);
        setTrainingLeft(res.trainingLeft ?? 0);
      } else if (wallet.current) setWallet({ ...wallet.current, balance: res.balance });
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  };

  const act = async (action: BjAction) => {
    if (!view || !placed || !mySeat || busy) return;
    setBusy(true);
    const body = { round: view.round, seat: placed.seat, step: mySeat.steps, action };
    const path = `/live/${BLACKJACK_LIVE}/act`;
    type Res = { view: LiveBlackjackView; balance: number };
    try {
      let res: Res;
      try {
        res = await request<Res>('POST', path, body);
      } catch (e) {
        // Décision numérotée : renvoyée après une coupure, elle n'est jouée qu'une fois.
        if (e instanceof ApiError && e.status === 0) res = await request<Res>('POST', path, body);
        else throw e;
      }
      live.receive(res.view);
      if (!placed.training && wallet.current && (action === 'double' || action === 'split'))
        setWallet({ ...wallet.current, balance: res.balance });
      if (placed.training && (action === 'double' || action === 'split'))
        setFakeBalance((b) => b - mySeat.hands[mySeat.active]!.bet);
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  };

  const turnName = view?.turn != null ? view.seats[view.turn]?.name : null;
  const status = !view
    ? 'Connexion à la table…'
    : view.phase === 'betting'
      ? view.seats.some(Boolean)
        ? `Mises ouvertes : ${secondsLeft} s`
        : 'Mises ouvertes : en attente d’un joueur'
      : view.phase === 'playing'
        ? myTurn
          ? `À toi de jouer : ${secondsLeft} s`
          : `${turnName ?? '…'} joue : ${secondsLeft} s`
        : 'Manche terminée';

  const tutorialSteps = [
    {
      text: 'Bienvenue au blackjack en direct ! Jusqu’à 5 joueurs affrontent la même banque. Les règles sont celles du blackjack classique, sans assurance.',
    },
    {
      text: 'Pendant les mises, choisis ta mise avec les jetons, puis touche « S’asseoir » sur une place libre.',
      done: !!placed,
    },
    {
      text: 'Chaque place joue à son tour : quand c’est le tien, tu as 15 secondes pour décider (sinon ta main reste).',
      done: !!placed && view?.phase !== 'betting',
    },
    {
      text: 'La banque joue en dernier, puis tout le monde est payé. Le salon, en bas, sert à discuter avec la table.',
    },
  ];

  return (
    <GameFrame
      gameId={BLACKJACK_LIVE}
      balance={balance}
      training={training}
      trainingLeft={canPlay ? trainingLeft : 0}
      onTraining={(t) => {
        if (t) setFakeBalance(TRAINING_BALANCE);
        setTraining(t);
      }}
      onTutorial={() => setTuto(true)}
      lastFair={null}
      rules={<LiveBlackjackRules />}
    >
      <Tutorial steps={tutorialSteps} open={tuto} onClose={() => setTuto(false)} />
      {!canPlay && (
        <p className="card-sm bg-banana p-3 font-medium">
          Les tables en direct sont réservées aux profils glsc.fr. Tu peux regarder la partie ; pour
          jouer et discuter,{' '}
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
      <div
        className={`card-sm flex items-center gap-2 p-3 font-display text-lg font-bold ${
          myTurn ? 'bg-banana' : betting ? 'bg-mint' : 'bg-white'
        }`}
        role="status"
        aria-live="polite"
        data-testid="live-status"
      >
        <Radio className="h-5 w-5 shrink-0" strokeWidth={3} aria-hidden />
        <span className="mr-auto">{status}</span>
        {!live.connected && view && <span className="text-sm">reconnexion…</span>}
      </div>
      {view?.phase === 'playing' && (
        <div className="h-2 overflow-hidden rounded-full border-2 border-ink bg-white" aria-hidden>
          <div
            className="h-full bg-ink transition-[width] duration-200"
            style={{ width: `${Math.min(100, ((view.endsAt - now) / BJL_TURN_MS) * 100)}%` }}
          />
        </div>
      )}

      <div className="felt flex flex-col gap-4 overflow-hidden p-3 sm:p-5" data-testid="table">
        <section aria-label="Banque" className="flex min-h-32 flex-col items-center gap-2">
          <p className="font-display font-bold text-white">
            Banque
            {view?.dealerTotal != null && (
              <span className="ml-2 rounded-full bg-ink px-2 py-0.5 text-sm">
                {view.dealerTotal > 21 ? `${view.dealerTotal} · sauté` : view.dealerTotal}
              </span>
            )}
          </p>
          <div className="flex justify-center">
            {view?.dealer.map((c, i) => (
              <div key={`${i}-${c ?? 'x'}`} className={i ? '-ml-8 sm:-ml-6' : ''}>
                <PlayingCard card={c} animate={!reduced} />
              </div>
            ))}
          </div>
        </section>
        <p className="text-center text-xs font-bold uppercase tracking-wide text-white">
          La banque reste sur 17 · blackjack payé 3 pour 2 · pas d’assurance
        </p>
        <ol className="grid grid-cols-2 gap-2 sm:grid-cols-5" aria-label="Places">
          {(view?.seats ?? Array<null>(5).fill(null)).map((s, i) => (
            <Seat
              key={i}
              index={i}
              seat={s}
              mine={placed?.seat === i}
              turn={view?.phase === 'playing' && view.turn === i}
              canSit={
                betting && canPlay && !placed && !s && !!bet && bet <= max && !blocked && !busy
              }
              bet={bet}
              onSit={() => void sit(i)}
              reduced={reduced}
            />
          ))}
        </ol>
      </div>

      <div aria-live="polite" className="min-h-8 text-center">
        {view?.phase === 'done' && placed && mySeat && settled?.round === round && (
          <p className="font-display text-lg font-bold">
            {placed.training ? 'Entraînement · ' : ''}
            {settled.payout > mySeat.bet
              ? `Tu gagnes ${formatChips(settled.payout - mySeat.bet)} !`
              : settled.payout === mySeat.bet
                ? 'Mise rendue.'
                : `Perdu ${formatChips(mySeat.bet - settled.payout)}.`}
          </p>
        )}
      </div>

      {myTurn ? (
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          {BJL_ACTIONS.map((a) => (
            <button
              key={a}
              type="button"
              className={`btn sm:flex-1 ${a === 'stand' ? 'btn-ink' : ''}`}
              disabled={busy || !view.legal.includes(a)}
              onClick={() => void act(a)}
            >
              {BJ_ACTION_LABELS[a]}
            </button>
          ))}
        </div>
      ) : (
        canPlay &&
        !placed && (
          <div className="flex flex-col gap-3">
            <ChipPicker value={chip} onChange={setChip} max={INFO.maxBet!} />
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                className="card-sm grid min-h-14 min-w-32 place-items-center bg-white px-4 font-display text-lg font-bold"
                onClick={() => {
                  if (bet + chip > max) return;
                  sfx.chip();
                  setBet((b) => b + chip);
                }}
                aria-label={`Poser un jeton de ${formatChips(chip)} (mise : ${formatChips(bet)})`}
              >
                Mise : {formatChips(bet)}
              </button>
              <button type="button" className="btn" disabled={!bet} onClick={() => setBet(0)}>
                Effacer
              </button>
              <button
                type="button"
                className="btn"
                disabled={!!bet || !lastBet || lastBet > max}
                onClick={() => setBet(lastBet)}
              >
                Rejouer {lastBet ? formatChips(lastBet) : ''}
              </button>
            </div>
            <p className="text-sm font-medium">
              {betting
                ? bet
                  ? 'Touche « S’asseoir » sur une place libre.'
                  : 'Pose ta mise, puis choisis une place libre.'
                : 'Les mises rouvrent à la prochaine manche.'}
            </p>
          </div>
        )
      )}

      {view && (
        <p className="flex flex-wrap items-center gap-2 text-xs">
          <ShieldCheck className="h-4 w-4" strokeWidth={3} aria-hidden />
          Manche n° {view.round}, empreinte{' '}
          <span className="break-all font-mono">{view.serverHash.slice(0, 16)}…</span>
          {view.previous && (
            <Link
              className="font-bold underline"
              href={`/verifier?jeu=${BLACKJACK_LIVE}&manche=${view.previous.round}&serveur=${view.previous.serverSeed}${
                view.previous.round === view.round ? `&empreinte=${view.serverHash}` : ''
              }`}
            >
              Vérifier la manche n° {view.previous.round}
            </Link>
          )}
        </p>
      )}
      <LiveChat messages={live.chat} canChat={canPlay} onSend={live.sendChat} />
    </GameFrame>
  );
}

function Seat({
  index,
  seat,
  mine,
  turn,
  canSit,
  bet,
  onSit,
  reduced,
}: {
  index: number;
  seat: LiveBjSeatView | null;
  mine: boolean;
  turn: boolean;
  canSit: boolean;
  bet: number;
  onSit: () => void;
  reduced: boolean;
}) {
  const label = `Place ${index + 1}`;
  return (
    <li
      aria-label={`${label}${seat ? ` : ${seat.name}${mine ? ' (toi)' : ''}` : ', libre'}${turn ? ', à son tour' : ''}`}
      className={`flex min-h-40 flex-col items-center gap-1 rounded-xl border-2 border-ink p-2 ${
        mine ? 'bg-felt-dark' : 'bg-felt-dark/60'
      } ${turn ? 'ring-4 ring-banana' : ''} ${index === 4 ? 'col-span-2 sm:col-span-1' : ''}`}
    >
      <p className="text-xs font-bold uppercase text-white">{label}</p>
      {seat ? (
        <>
          <p className="max-w-full truncate font-display font-bold text-white">
            {seat.name}
            {mine ? ' (toi)' : ''}
          </p>
          {seat.hands.length === 0 ? (
            <p className="rounded-full bg-white px-2 py-0.5 text-sm font-bold text-ink">
              mise {formatChips(seat.bet)}
              {seat.training ? ' · entraînement' : ''}
            </p>
          ) : (
            seat.hands.map((h, k) => (
              <div
                key={k}
                className={`flex flex-col items-center gap-1 rounded-lg p-1 ${
                  turn && k === seat.active ? 'bg-ink/30' : ''
                }`}
              >
                <div className="flex">
                  {h.cards.map((c, j) => (
                    <div key={`${j}-${c}`} className={j ? '-ml-6' : ''}>
                      <PlayingCard card={c} size="sm" animate={!reduced} />
                    </div>
                  ))}
                </div>
                <p className="flex flex-wrap items-center justify-center gap-1 text-xs font-bold">
                  <span className="rounded-full bg-ink px-2 py-0.5 text-white">
                    {h.total}
                    {h.soft && h.total < 21 ? ' souple' : ''}
                  </span>
                  <span className="rounded-full bg-white px-2 py-0.5 text-ink">
                    {formatChips(h.bet)}
                    {h.doubled ? ' ×2' : ''}
                  </span>
                  {h.result && (
                    <span
                      className={`rounded-full border-2 border-ink px-2 py-0.5 text-ink ${RESULT[h.result].bg}`}
                    >
                      {RESULT[h.result].label}
                    </span>
                  )}
                </p>
              </div>
            ))
          )}
        </>
      ) : canSit ? (
        <button type="button" className="btn btn-banana mt-auto" onClick={onSit}>
          S’asseoir · {formatChips(bet)}
        </button>
      ) : (
        <p className="mt-auto text-sm font-medium text-white">Libre</p>
      )}
    </li>
  );
}

function LiveBlackjackRules() {
  return (
    <>
      <p>
        Blackjack à 6 jeux, en direct : jusqu’à 5 joueurs face à la même banque. Les mises restent
        ouvertes 15 secondes (tant que personne ne s’est assis, elles restent ouvertes). Puis chaque
        place joue à son tour, de la 1re à la 5e, avec 15 secondes par décision : sans décision, la
        main reste.
      </p>
      <ul>
        <li>La banque reste sur tous les 17 ; elle vérifie son blackjack avec un as ou un 10.</li>
        <li>Blackjack payé 3 pour 2 ; victoire 1 pour 1 ; égalité : mise rendue.</li>
        <li>Doubler sur les 2 premières cartes, aussi après séparation (une seule carte).</li>
        <li>Séparer une paire jusqu’à 4 mains ; as séparés : une carte chacun.</li>
        <li>Pas d’assurance. Mise paire, jusqu’à {formatChips(INFO.maxBet!)} jetons.</li>
        <li>Réservé aux profils glsc.fr ; les invités peuvent regarder.</li>
      </ul>
      <p>
        Équité : le sabot de chaque manche est tiré d’une graine dont l’empreinte est publiée à
        l’ouverture des mises, révélée à la fin. Il se recalcule sur{' '}
        <a className="font-bold underline" href={`/verifier?jeu=${BLACKJACK_LIVE}`}>
          la page Vérifier
        </a>{' '}
        avec le numéro de manche. Si le serveur s’arrête en pleine manche, elle est annulée et les
        mises sont remboursées.
      </p>
    </>
  );
}
