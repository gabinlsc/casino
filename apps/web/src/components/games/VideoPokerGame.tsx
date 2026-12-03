'use client';

import {
  VP_HANDS,
  gameById,
  vpHoldValues,
  type FairRef,
  type VpBet,
  type VpView,
} from '@casino/shared';
import { Lightbulb } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { GameFrame } from '@/components/game/GameFrame';
import { PlayingCard, cardName } from '@/components/game/PlayingCard';
import { Tutorial, useTutorial } from '@/components/game/Tutorial';
import { formatChips } from '@/lib/format';
import { useStepGame } from '@/lib/game';
import { useReducedMotion } from '@/lib/reduced-motion';
import { sfx } from '@/lib/sound';

const INFO = gameById('video-poker')!;
const BETS = [1, 5, 10, 25, 50, 100, 250, 500, 1_000] as const;

export function VideoPokerGame() {
  const g = useStepGame<VpBet, VpView>('video-poker');
  const reduced = useReducedMotion();
  const [tuto, setTuto] = useTutorial('video-poker');
  const [bet, setBet] = useState(10);
  const [held, setHeld] = useState<number[]>([]);
  const [advice, setAdvice] = useState<{ hold: number[]; ev: number } | null>(null);
  const [rounds, setRounds] = useState(0);
  const [fair, setFair] = useState<FairRef | null>(null);
  const [dealKey, setDealKey] = useState(0);
  const prevDone = useRef(true);

  const round = g.round;
  const view = round?.view ?? null;
  const playing = !!round && !round.done;

  useEffect(() => {
    if (!round) return;
    if (round.done && !prevDone.current) {
      setRounds((n) => n + 1);
      if (round.fair) setFair(round.fair);
      const p = round.payout ?? 0;
      if (p >= round.stake * 25) sfx.bigWin();
      else if (p > 0) sfx.win();
      else sfx.lose();
    }
    prevDone.current = round.done;
  }, [round]);

  const deal = async () => {
    if (g.busy || playing) return;
    sfx.card();
    setHeld([]);
    setAdvice(null);
    const res = await g.start({ amount: bet });
    if (res) setDealKey((k) => k + 1);
  };

  const draw = async () => {
    if (!view || g.busy) return;
    sfx.card();
    setAdvice(null);
    const res = await g.act({ hold: held }, 0);
    if (res) setDealKey((k) => k + 1);
  };

  const toggle = (i: number) => {
    if (!playing) return;
    sfx.click();
    setHeld((h) => (h.includes(i) ? h.filter((x) => x !== i) : [...h, i].sort()));
  };

  const showAdvice = () => {
    if (!view) return;
    // ~0,2 s de calcul : on laisse d'abord le bouton s'afficher comme pressé.
    setTimeout(() => setAdvice(vpHoldValues(view.hand)[0]!), 0);
  };

  // Clavier : 1 à 5 pour garder une carte, Entrée pour tirer/distribuer.
  const ref = useRef({ toggle, draw, deal, playing });
  ref.current = { toggle, draw, deal, playing };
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
      const n = Number(e.key);
      if (n >= 1 && n <= 5) ref.current.toggle(n - 1);
      // Entrée sur un bouton l'active déjà : on ne double pas l'action.
      else if (e.key === 'Enter' && !t?.closest('button, a'))
        void (ref.current.playing ? ref.current.draw() : ref.current.deal());
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const shownHeld = playing ? held : (view?.held ?? []);
  const result = round?.done ? view?.result : (view?.dealt ?? null);

  const tutorialSteps = [
    {
      text: 'Bienvenue au vidéo poker ! Tu reçois 5 cartes, tu gardes celles que tu veux, les autres sont remplacées une fois. La main finale est payée selon la table.',
    },
    { text: 'Choisis ta mise, puis « Distribuer ».', done: playing || rounds > 0 },
    {
      text: 'Touche les cartes à garder (elles passent en « Gardée »), puis « Tirer ». Le bouton « Conseil » montre le meilleur choix, calculé exactement.',
      done: rounds > 0,
    },
    {
      text: 'Il faut au moins une paire de valets pour être payé. Tu peux t’entraîner gratuitement en cochant « Entraînement ».',
    },
  ];

  return (
    <GameFrame
      gameId="video-poker"
      balance={g.balance}
      training={g.training}
      trainingLeft={g.trainingLeft}
      onTraining={g.setTraining}
      onTutorial={() => setTuto(true)}
      lastFair={fair}
      rules={<VideoPokerRules />}
    >
      <Tutorial steps={tutorialSteps} open={tuto} onClose={() => setTuto(false)} />

      <div className="card-sm overflow-x-auto bg-white p-2">
        <table className="w-full text-sm">
          <caption className="sr-only">Table des gains pour une mise de {bet}</caption>
          <thead>
            <tr className="text-left">
              <th scope="col">Main</th>
              <th scope="col" className="text-right">
                Gain (mise {formatChips(bet)})
              </th>
            </tr>
          </thead>
          <tbody>
            {VP_HANDS.map((h) => (
              <tr
                key={h.id}
                className={`border-t-2 border-ink/10 ${result === h.id ? 'bg-banana font-bold' : ''}`}
              >
                <th scope="row" className="py-0.5 text-left font-medium">
                  {h.name}
                </th>
                <td className="text-right font-bold">{formatChips(h.pay * (view?.bet ?? bet))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="felt flex flex-col items-center gap-3 overflow-hidden p-3 sm:p-5">
        <div
          role="group"
          aria-label="Tes cartes"
          className="grid w-full max-w-xl grid-cols-5 gap-1.5 sm:gap-3"
        >
          {(view?.hand ?? [null, null, null, null, null]).map((c, i) => {
            const isHeld = shownHeld.includes(i);
            const advised = advice?.hold.includes(i);
            return (
              <button
                key={`${dealKey}-${i}-${c ?? 'x'}`}
                type="button"
                disabled={!playing || g.busy}
                aria-pressed={playing ? isHeld : undefined}
                aria-label={c ? `${cardName(c)}${isHeld ? ', gardée' : ''}` : 'Carte face cachée'}
                onClick={() => toggle(i)}
                className="flex flex-col items-center gap-1 disabled:cursor-default"
              >
                <span
                  className={`transition-transform ${isHeld && playing ? '-translate-y-2' : ''}`}
                >
                  <PlayingCard
                    card={c}
                    animate={!reduced && !!c && !(round?.done && view?.held?.includes(i))}
                    delay={i * 60}
                    highlight={!!advised}
                  />
                </span>
                <span
                  className={`rounded-full border-2 px-2 text-xs font-bold ${
                    isHeld ? 'border-ink bg-banana text-ink' : 'border-transparent'
                  }`}
                  aria-hidden
                >
                  {isHeld ? 'Gardée' : ' '}
                </span>
              </button>
            );
          })}
        </div>
        <div aria-live="polite" className="min-h-7 text-center font-display text-lg font-bold">
          {round?.done
            ? view?.result
              ? `${VP_HANDS.find((h) => h.id === view.result)!.name} : ${formatChips(round.payout!)}`
              : 'Pas de combinaison payante'
            : playing && view?.dealt
              ? `Déjà en main : ${VP_HANDS.find((h) => h.id === view.dealt)!.name}`
              : ''}
        </div>
      </div>

      {playing ? (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="btn !min-h-9 !py-1"
            onClick={showAdvice}
            disabled={g.busy}
          >
            <Lightbulb className="h-4 w-4" strokeWidth={3} aria-hidden /> Conseil
          </button>
          {advice && (
            <p className="font-medium" aria-live="polite">
              Meilleur choix :{' '}
              <strong>
                {advice.hold.length
                  ? `garder ${advice.hold.map((i) => cardName(view!.hand[i]!)).join(', ')}`
                  : 'tout jeter'}
              </strong>{' '}
              (rend en moyenne {advice.ev.toLocaleString('fr-FR', { maximumFractionDigits: 3 })} ×
              la mise)
            </p>
          )}
          <button
            type="button"
            className="btn btn-ink ml-auto min-w-40"
            disabled={g.busy}
            onClick={() => void draw()}
          >
            Tirer{held.length ? ` (${held.length} gardée${held.length > 1 ? 's' : ''})` : ''}
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <fieldset className="flex flex-wrap gap-2">
            <legend className="mb-1 font-display font-bold">Mise</legend>
            {BETS.filter((b) => b <= INFO.maxBet!).map((b) => (
              <button
                key={b}
                type="button"
                aria-pressed={bet === b}
                className={`btn !min-h-10 !px-3 !py-1 ${bet === b ? 'btn-ink' : ''}`}
                onClick={() => {
                  sfx.chip();
                  setBet(b);
                }}
              >
                {formatChips(b)}
              </button>
            ))}
          </fieldset>
          <button
            type="button"
            className="btn btn-ink !min-h-14 text-lg"
            disabled={g.busy || bet > g.balance || !!g.me?.responsible?.block}
            onClick={() => void deal()}
          >
            Distribuer · {formatChips(bet)}
          </button>
        </div>
      )}
      <p className="hidden text-xs sm:block">
        Clavier : 1 à 5 pour garder une carte, Entrée pour tirer.
      </p>
    </GameFrame>
  );
}

function VideoPokerRules() {
  return (
    <>
      <p>
        « Jacks or Better » avec la table 9/6 : un jeu de 52 cartes mélangé à chaque main. Tu reçois
        5 cartes, tu gardes celles que tu veux, les autres sont remplacées par les cartes suivantes
        du paquet, une seule fois.
      </p>
      <ul>
        {VP_HANDS.map((h) => (
          <li key={h.id}>
            {h.name} : {h.pay} pour 1{h.id === 'jacks' ? ' (la mise est rendue)' : ''}
          </li>
        ))}
        <li>Une paire de 10 ou moins ne paie pas.</li>
        <li>
          Une main laissée en plan 30 minutes est tirée pour toi, en gardant les cartes du meilleur
          choix.
        </li>
      </ul>
      <p>
        Avec le meilleur choix à chaque main (bouton « Conseil »), le retour est de 99,5439 % :
        valeur exacte, calculée sur les 2 598 960 mains possibles et les 32 façons de garder. Le
        paquet entier est fixé avant la donne par{' '}
        <a className="font-bold underline" href="/verifier?jeu=video-poker">
          un calcul vérifiable
        </a>
        .
      </p>
    </>
  );
}
