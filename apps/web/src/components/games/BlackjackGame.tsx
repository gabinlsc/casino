'use client';

import {
  BJ_ACTION_LABELS,
  basicStrategy,
  gameById,
  type BjAction,
  type BjBet,
  type BjResult,
  type BjView,
  type FairRef,
} from '@casino/shared';
import { Lightbulb } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { ChipPicker } from '@/components/game/ChipPicker';
import { GameFrame } from '@/components/game/GameFrame';
import { PlayingCard } from '@/components/game/PlayingCard';
import { Tutorial, useTutorial } from '@/components/game/Tutorial';
import { formatChips } from '@/lib/format';
import { useStepGame } from '@/lib/game';
import { useReducedMotion } from '@/lib/reduced-motion';
import { sfx } from '@/lib/sound';

const INFO = gameById('blackjack')!;
const RESULT: Record<BjResult, { label: string; bg: string }> = {
  blackjack: { label: 'Blackjack !', bg: 'bg-banana' },
  win: { label: 'Gagné', bg: 'bg-mint' },
  push: { label: 'Égalité', bg: 'bg-sky' },
  lose: { label: 'Perdu', bg: 'bg-white' },
  bust: { label: 'Sauté', bg: 'bg-coral' },
};
const KEYS: Record<string, BjAction> = { c: 'hit', r: 'stand', d: 'double', s: 'split' };

export function BlackjackGame() {
  const g = useStepGame<BjBet, BjView>('blackjack');
  const reduced = useReducedMotion();
  const [tuto, setTuto] = useTutorial('blackjack');
  const [chip, setChip] = useState(50);
  const [bet, setBet] = useState(0);
  const [lastBet, setLastBet] = useState(0);
  const [advice, setAdvice] = useState(false);
  const [rounds, setRounds] = useState(0);
  const [fair, setFair] = useState<FairRef | null>(null);
  const [decisions, setDecisions] = useState(0);
  const prevDone = useRef(false);

  const round = g.round;
  const view = round?.view ?? null;
  const playing = !!round && !round.done;
  const max = Math.min(INFO.maxBet!, g.balance);

  // Fin de manche : sons, compteur, équité.
  useEffect(() => {
    if (!round) return;
    if (round.done && !prevDone.current) {
      setRounds((n) => n + 1);
      if (round.fair) setFair(round.fair);
      const p = round.payout ?? 0;
      if (p > round.stake) {
        if (view?.hands.some((h) => h.result === 'blackjack')) sfx.bigWin();
        else sfx.win();
      } else if (p < round.stake) sfx.lose();
    }
    prevDone.current = round.done;
  }, [round, view]);

  const deal = async () => {
    if (!bet || g.busy || playing) return;
    sfx.card();
    const res = await g.start({ amount: bet });
    if (res) {
      setLastBet(bet);
      setBet(0);
    }
  };

  const act = async (a: BjAction) => {
    if (!round || g.busy || !view?.legal.includes(a)) return;
    if (a === 'hit' || a === 'double' || a === 'split') sfx.card();
    else sfx.click();
    const res = await g.act(a, view.steps);
    if (res) setDecisions((n) => n + 1);
  };

  // Raccourcis clavier : C carte, R rester, D doubler, S séparer.
  const actRef = useRef(act);
  actRef.current = act;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        t?.closest('input, select, textarea, [role="dialog"]')
      )
        return;
      const a = KEYS[e.key.toLowerCase()];
      if (a) void actRef.current(a);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const hand = view && view.phase === 'player' ? view.hands[view.active] : null;
  const tip =
    view && playing && view.dealer[0]
      ? basicStrategy(hand?.cards ?? view.hands[0]!.cards, view.dealer[0], view.legal)
      : null;

  const addChip = () => {
    if (playing || bet + chip > max) return;
    sfx.chip();
    if (round?.done) g.clear();
    setBet((b) => b + chip);
  };

  const tutorialSteps = [
    {
      text: 'Bienvenue au blackjack ! Le but : battre la banque en approchant 21 sans le dépasser. Les figures valent 10, l’as 1 ou 11.',
    },
    {
      text: 'Choisis un jeton, touche la zone de mise pour le poser, puis « Distribuer ».',
      done: rounds > 0 || playing,
    },
    {
      text: 'À toi : « Carte » pour en tirer une, « Rester » pour garder ta main. « Doubler » double la mise contre une seule carte ; avec une paire, « Séparer » joue deux mains.',
      done: decisions > 0 || rounds > 0,
    },
    {
      text: 'La banque joue ensuite : elle tire jusqu’à 17 et reste sur tous les 17. Un blackjack (as + figure d’emblée) paie 3 pour 2.',
      done: rounds > 0,
    },
    {
      text: 'Le bouton « Conseil » montre le meilleur coup selon la stratégie de base. Tu peux aussi t’entraîner gratuitement en cochant « Entraînement ».',
    },
  ];

  return (
    <GameFrame
      gameId="blackjack"
      balance={g.balance}
      training={g.training}
      trainingLeft={g.trainingLeft}
      onTraining={g.setTraining}
      onTutorial={() => setTuto(true)}
      lastFair={fair}
      rules={<BlackjackRules />}
    >
      <Tutorial steps={tutorialSteps} open={tuto} onClose={() => setTuto(false)} />
      <div className="felt flex flex-col gap-4 overflow-hidden p-4 sm:p-6" data-testid="table">
        <section aria-label="Banque" className="flex min-h-36 flex-col items-center gap-2">
          <p className="font-display font-bold">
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
                <PlayingCard card={c} animate={!reduced} delay={i >= 2 ? (i - 1) * 350 : 0} />
              </div>
            ))}
          </div>
        </section>

        <p className="text-center text-xs font-bold uppercase tracking-wide">
          La banque reste sur 17 · blackjack payé 3 pour 2 · assurance 2 pour 1
        </p>

        <section aria-label="Tes mains" className="flex min-h-40 flex-wrap justify-center gap-4">
          {view ? (
            view.hands.map((h, i) => {
              const active = playing && view.phase === 'player' && i === view.active;
              return (
                <div
                  key={i}
                  aria-label={`Main ${i + 1}${active ? ' (en jeu)' : ''}`}
                  role="group"
                  className={`flex flex-col items-center gap-2 rounded-xl p-2 ${
                    active ? 'bg-felt-dark ring-4 ring-banana' : ''
                  }`}
                >
                  <div className="flex">
                    {h.cards.map((c, k) => (
                      <div key={`${k}-${c}`} className={k ? '-ml-8 sm:-ml-10' : ''}>
                        <PlayingCard card={c} animate={!reduced} />
                      </div>
                    ))}
                  </div>
                  <p className="flex flex-wrap items-center justify-center gap-1 text-sm font-bold">
                    <span className="rounded-full bg-ink px-2 py-0.5">
                      {h.total}
                      {h.soft && h.total < 21 ? ' souple' : ''}
                    </span>
                    <span className="rounded-full bg-white px-2 py-0.5 text-ink">
                      mise {formatChips(h.bet)}
                      {h.doubled ? ' (doublée)' : ''}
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
              );
            })
          ) : (
            <p className="self-center font-medium">Pose ta mise pour commencer.</p>
          )}
        </section>

        <div aria-live="polite" className="min-h-8 text-center">
          {round?.done && (
            <p className="font-display text-lg font-bold">
              {round.payout! > round.stake
                ? `Tu gagnes ${formatChips(round.payout! - round.stake)} !`
                : round.payout === round.stake
                  ? 'Mise rendue.'
                  : `Perdu ${formatChips(round.stake - round.payout!)}.`}
              {view && view.insurancePayout > 0 && ' (assurance payée)'}
            </p>
          )}
          {view?.phase === 'insurance' && (
            <p className="font-display font-bold">
              La banque montre un as : assurance pour {formatChips(view.hands[0]!.bet / 2)} ?
            </p>
          )}
        </div>
      </div>

      {playing && view ? (
        <div className="flex flex-col gap-2">
          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
            {(view.phase === 'insurance'
              ? (['insure', 'no-insure'] as const)
              : (['hit', 'stand', 'double', 'split'] as const)
            ).map((a) => (
              <button
                key={a}
                type="button"
                className={`btn sm:flex-1 ${
                  advice && tip === a
                    ? 'btn-banana ring-4 ring-ink'
                    : a === 'stand' || a === 'no-insure'
                      ? 'btn-ink'
                      : ''
                }`}
                disabled={g.busy || !view.legal.includes(a)}
                onClick={() => void act(a)}
                aria-keyshortcuts={Object.entries(KEYS).find(([, v]) => v === a)?.[0]}
              >
                {BJ_ACTION_LABELS[a]}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="btn !min-h-9 !py-1"
              aria-pressed={advice}
              onClick={() => setAdvice((x) => !x)}
            >
              <Lightbulb className="h-4 w-4" strokeWidth={3} aria-hidden /> Conseil
            </button>
            {advice && tip && (
              <p className="font-medium" aria-live="polite">
                Stratégie de base : <strong>{BJ_ACTION_LABELS[tip]}</strong>
              </p>
            )}
            <p className="ml-auto hidden text-xs sm:block">
              Clavier : C carte · R rester · D doubler · S séparer
            </p>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <ChipPicker value={chip} onChange={setChip} max={INFO.maxBet!} />
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="card-sm grid min-h-14 min-w-32 place-items-center bg-white px-4 font-display text-lg font-bold"
              onClick={addChip}
              disabled={g.busy}
              aria-label={`Poser un jeton de ${formatChips(chip)} (mise : ${formatChips(bet)})`}
            >
              Mise : {formatChips(bet)}
            </button>
            <button
              type="button"
              className="btn"
              disabled={!bet || g.busy}
              onClick={() => setBet(0)}
            >
              Effacer
            </button>
            <button
              type="button"
              className="btn"
              disabled={!!bet || !lastBet || lastBet > max || g.busy}
              onClick={() => setBet(lastBet)}
            >
              Rejouer {lastBet ? formatChips(lastBet) : ''}
            </button>
            <button
              type="button"
              className="btn btn-ink ml-auto"
              disabled={!bet || bet > max || g.busy || !!g.me?.responsible?.block}
              onClick={() => void deal()}
            >
              Distribuer · {formatChips(bet)}
            </button>
          </div>
        </div>
      )}
    </GameFrame>
  );
}

function BlackjackRules() {
  return (
    <>
      <p>
        Le but : finir plus près de 21 que la banque sans dépasser 21. Les cartes de 2 à 10 valent
        leur nombre, les figures 10, l’as 1 ou 11 (une main « souple » compte un as pour 11).
      </p>
      <ul>
        <li>6 jeux de 52 cartes, mélangés à chaque manche.</li>
        <li>
          Blackjack (as + carte de valeur 10 en deux cartes) : payé 3 pour 2. Les autres gains : 1
          pour 1. Égalité : mise rendue.
        </li>
        <li>
          La banque tire jusqu’à 17 et reste sur tous les 17, même souples. Si elle montre un as ou
          une figure, elle regarde aussitôt sa carte cachée : avec un blackjack, la manche s’arrête.
        </li>
        <li>Doubler : sur les deux premières cartes, y compris après une séparation.</li>
        <li>
          Séparer : une paire de même valeur, jusqu’à 4 mains. As séparés : une seule carte chacun,
          et un 21 obtenu ainsi n’est pas un blackjack.
        </li>
        <li>
          Assurance quand la banque montre un as : la moitié de ta mise, payée 2 pour 1 si la banque
          a un blackjack. Pas d’abandon.
        </li>
        <li>La mise est un nombre pair (3 pour 2 et assurance toujours exacts).</li>
        <li>
          Une manche laissée en plan est gardée ; sans action pendant 30 minutes, elle est terminée
          pour toi : assurance refusée, tu restes sur toutes tes mains.
        </li>
      </ul>
      <p>
        Retour au joueur avec la stratégie de base (bouton « Conseil ») : environ 99,6 %, mesuré sur
        80 millions de mains simulées. Le sabot entier est fixé avant la donne par{' '}
        <a className="font-bold underline" href="/verifier?jeu=blackjack">
          un calcul vérifiable
        </a>
        .
      </p>
    </>
  );
}
