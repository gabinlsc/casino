'use client';

import {
  MINES_MAX,
  MINES_MIN,
  MINES_TILES,
  gameById,
  minesPayoutFor,
  type FairRef,
  type MinesBet,
  type MinesView,
} from '@casino/shared';
import { useEffect, useRef, useState } from 'react';
import { BetAmount } from '@/components/game/BetAmount';
import { GameFrame } from '@/components/game/GameFrame';
import { Tutorial, useTutorial } from '@/components/game/Tutorial';
import { SymbolIcon } from './slot-symbols';
import { formatChips } from '@/lib/format';
import { useStepGame } from '@/lib/game';
import { sfx } from '@/lib/sound';

const INFO = gameById('mines')!;
const QUICK = [1, 3, 5, 10, 24] as const;
const mult = (m: number) => `×${m.toLocaleString('fr-FR', { maximumFractionDigits: 2 })}`;
const tileName = (i: number) => `Case ligne ${Math.floor(i / 5) + 1}, colonne ${(i % 5) + 1}`;

const Mine = () => (
  <svg viewBox="0 0 48 48" className="h-3/5 w-3/5" aria-hidden focusable="false">
    <path fill="none" stroke="#16213F" strokeWidth="5" strokeLinecap="round" d="M34 16l6-6" />
    <path fill="#EFBE4F" d="M42 1l1.500 5L48 7l-4 2.500L45 14l-4-3l-4 2l1.500-4.500L36 5h4.500Z" />
    <circle cx="21" cy="28" r="17" fill="#16213F" />
    <path fill="#FFF" fillOpacity=".4" d="M10 26a11 11 0 0 1 10-9v4a7 7 0 0 0-6 5Z" />
  </svg>
);

export function MinesGame() {
  const g = useStepGame<MinesBet, MinesView>('mines');
  const [tuto, setTuto] = useTutorial('mines');
  const [amount, setAmount] = useState(10);
  const [mines, setMines] = useState(3);
  const [rounds, setRounds] = useState(0);
  const [history, setHistory] = useState<{ won: boolean; m: number }[]>([]);
  const [fair, setFair] = useState<FairRef | null>(null);
  const prevDone = useRef(true);

  const round = g.round;
  const view = round?.view ?? null;
  const playing = !!round && !round.done;

  useEffect(() => {
    if (!round) return;
    if (round.done && !prevDone.current) {
      setRounds((n) => n + 1);
      const won = round.view.hit === null;
      setHistory((h) => [{ won, m: round.view.multiplier }, ...h].slice(0, 20));
      if (round.fair) setFair(round.fair);
      if (!won) sfx.lose();
      else if (round.view.multiplier >= 10) sfx.bigWin();
      else sfx.win();
    }
    prevDone.current = round.done;
  }, [round]);

  const bet = async () => {
    if (g.busy || playing) return;
    sfx.click();
    await g.start({ amount, mines });
  };

  const reveal = async (i: number) => {
    if (!playing || g.busy || view!.revealed.includes(i)) return;
    const res = await g.act({ reveal: i }, view!.revealed.length);
    if (res && res.view.hit === null) sfx.chip();
  };

  const random = () => {
    if (!view) return;
    const hidden = Array.from({ length: MINES_TILES }, (_, i) => i).filter(
      (i) => !view.revealed.includes(i),
    );
    void reveal(hidden[Math.floor(Math.random() * hidden.length)]!);
  };

  const cashout = async () => {
    if (!playing || g.busy || !view!.revealed.length) return;
    sfx.coins();
    await g.act({ cashout: true }, view!.revealed.length);
  };

  const tutorialSteps = [
    {
      text: 'Bienvenue aux mines ! 25 cases, dont quelques mines cachées. Chaque case sûre découverte augmente ton gain ; une mine fait tout perdre.',
    },
    {
      text: 'Choisis le nombre de mines (plus il y en a, plus chaque case rapporte), ta mise, puis « Miser ».',
      done: playing || rounds > 0,
    },
    {
      text: 'Découvre des cases, puis « Encaisser » quand tu veux. À toi de t’arrêter à temps !',
      done: rounds > 0,
    },
    {
      text: 'Le gain de chaque case est calculé pour que le retour soit de 99 %, quelle que soit ta façon de jouer. Entraîne-toi gratuitement en cochant « Entraînement ».',
    },
  ];

  const tile = (i: number) => {
    const isGem = !!view?.revealed.includes(i);
    const isMine = !!view?.layout?.includes(i);
    const hit = view?.hit === i;
    const shown = isGem || (round?.done && view?.layout);
    const state = isGem
      ? 'diamant'
      : round?.done && isMine
        ? 'mine'
        : round?.done
          ? 'sûre'
          : 'cachée';
    return (
      <button
        key={i}
        type="button"
        disabled={!playing || g.busy || isGem}
        aria-label={`${tileName(i)}, ${state}`}
        onClick={() => void reveal(i)}
        className={`grid aspect-square place-items-center rounded-md transition-colors ${
          hit
            ? 'bg-loss'
            : isGem
              ? 'bg-gain'
              : shown && isMine
                ? 'bg-sand'
                : shown
                  ? 'bg-sand/50'
                  : 'bg-sand enabled:hover:bg-brass'
        } disabled:cursor-default`}
      >
        {shown && isMine ? (
          <Mine />
        ) : shown ? (
          <SymbolIcon id="diamant" className={`h-3/5 w-3/5 ${isGem ? '' : 'opacity-40'}`} />
        ) : null}
      </button>
    );
  };

  const k = view?.revealed.length ?? 0;

  return (
    <GameFrame
      gameId="mines"
      balance={g.balance}
      training={g.training}
      trainingLeft={g.trainingLeft}
      onTraining={g.setTraining}
      onTutorial={() => setTuto(true)}
      lastFair={fair}
      rules={<MinesRules />}
    >
      <Tutorial steps={tutorialSteps} open={tuto} onClose={() => setTuto(false)} />

      <div className="grid gap-4 md:grid-cols-[minmax(0,26rem)_1fr]">
        <div className="felt p-3 sm:p-5">
          <div role="group" aria-label="Grille" className="grid grid-cols-5 gap-1.5 sm:gap-2">
            {Array.from({ length: MINES_TILES }, (_, i) => tile(i))}
          </div>
        </div>

        <div className="flex flex-col gap-3">
          <p
            aria-live="polite"
            data-testid="mines-result"
            className="card-sm min-h-12 bg-paper p-3 text-center text-lg font-bold"
          >
            {round?.done && view
              ? view.hit !== null
                ? 'Mine ! Mise perdue'
                : `Encaissé ${mult(view.multiplier)} : ${formatChips(round.payout!)} jetons`
              : playing && view
                ? k
                  ? `${k} case${k > 1 ? 's' : ''} sûre${k > 1 ? 's' : ''} · ${mult(view.multiplier)}${view.next ? ` · suivante ${mult(view.next)}` : ''}`
                  : `${view.mines} mine${view.mines > 1 ? 's' : ''} : découvre une case (${mult(view.next!)})`
                : 'Choisis tes mines et ta mise'}
          </p>

          {playing ? (
            <>
              <button
                type="button"
                className="btn btn-main !min-h-14 text-lg"
                disabled={g.busy || !k}
                onClick={() => void cashout()}
              >
                Encaisser
                {k ? ` · ${formatChips(minesPayoutFor(view!.amount, view!.mines, k))}` : ''}
              </button>
              <button type="button" className="btn" disabled={g.busy} onClick={random}>
                Case au hasard
              </button>
            </>
          ) : (
            <>
              <div>
                <label htmlFor="mines-count" className="font-bold">
                  Mines
                </label>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  <select
                    id="mines-count"
                    className="field !w-24"
                    value={mines}
                    onChange={(e) => setMines(Number(e.target.value))}
                  >
                    {Array.from({ length: MINES_MAX - MINES_MIN + 1 }, (_, i) => i + MINES_MIN).map(
                      (m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ),
                    )}
                  </select>
                  {QUICK.map((m) => (
                    <button
                      key={m}
                      type="button"
                      aria-pressed={mines === m}
                      aria-label={`${m} mine${m > 1 ? 's' : ''}`}
                      className={`btn !px-3 ${mines === m ? 'btn-on' : ''}`}
                      onClick={() => {
                        sfx.click();
                        setMines(m);
                      }}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>
              <BetAmount
                value={amount}
                onChange={setAmount}
                max={Math.min(INFO.maxBet!, g.balance)}
              />
              <button
                type="button"
                className="btn btn-main !min-h-14 text-lg"
                disabled={
                  g.busy || amount > Math.min(INFO.maxBet!, g.balance) || !!g.me?.responsible?.block
                }
                onClick={() => void bet()}
              >
                Miser · {formatChips(amount)}
              </button>
            </>
          )}

          {history.length > 0 && (
            <div>
              <h2 className="mb-1 text-sm font-bold">Dernières parties</h2>
              <ol className="flex flex-wrap gap-1" aria-label="Dernières parties">
                {history.map((h, i) => (
                  <li
                    key={i}
                    className={`rounded px-2 py-0.5 text-sm font-bold ${h.won ? 'bg-gain' : 'bg-loss'}`}
                  >
                    {h.won ? mult(h.m) : 'mine'}
                  </li>
                ))}
              </ol>
            </div>
          )}
        </div>
      </div>
    </GameFrame>
  );
}

function MinesRules() {
  return (
    <>
      <p>
        Une grille de 5 × 5 cases cache de 1 à 24 mines, placées avant ta mise. Découvre les cases
        une à une : une mine fait perdre la mise ; sinon tu peux encaisser à tout moment après la
        première case. Toutes les cases sûres trouvées : encaissé d’office.
      </p>
      <ul>
        <li>
          Avec m mines, après k cases sûres, le multiplicateur vaut 0,99 × C(25, k) ÷ C(25 − m, k)
          (C : nombre de combinaisons). Exemple : 3 mines, 1 case : ×1,125 ; 24 mines, 1 case :
          ×24,75.
        </li>
        <li>Le gain est arrondi au jeton inférieur.</li>
        <li>
          Une partie laissée en plan 30 minutes est encaissée au multiplicateur atteint, ou la mise
          est rendue si aucune case n’a été découverte.
        </li>
      </ul>
      <p>
        La chance d’arriver à k cases sûres valant exactement C(25 − m, k) ÷ C(25, k), chaque
        encaissement rapporte en moyenne 99 % de la mise : aucune façon de jouer ne fait mieux ni
        moins bien. Les mines sont placées avant ta mise par{' '}
        <a className="font-bold underline" href="/verifier?jeu=mines">
          un calcul vérifiable
        </a>
        .
      </p>
    </>
  );
}
