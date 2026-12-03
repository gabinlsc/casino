'use client';

import {
  DICE_MAX_CHANCE,
  DICE_MIN_CHANCE,
  DICE_SIDES,
  diceMultiplier,
  dicePayout,
  diceTarget,
  gameById,
  type DiceBet,
  type DiceOutcome,
  type FairRef,
} from '@casino/shared';
import { useEffect, useRef, useState } from 'react';
import { BetAmount } from '@/components/game/BetAmount';
import { GameFrame } from '@/components/game/GameFrame';
import { Tutorial, useTutorial } from '@/components/game/Tutorial';
import { formatChips } from '@/lib/format';
import { useGame } from '@/lib/game';
import { useReducedMotion } from '@/lib/reduced-motion';
import { sfx } from '@/lib/sound';

const INFO = gameById('dice')!;
const ROLL_MS = 600;

/** Centièmes → « 49,50 ». */
const hundredths = (n: number) => (n / 100).toFixed(2).replace('.', ',');
const multiplierText = (chance: number) =>
  `×${diceMultiplier(chance).toLocaleString('fr-FR', { maximumFractionDigits: 4 })}`;

export function DiceGame() {
  const g = useGame<DiceBet, DiceOutcome>('dice');
  const reduced = useReducedMotion();
  const [tuto, setTuto] = useTutorial('dice');
  const [amount, setAmount] = useState(10);
  const [chance, setChance] = useState(4_950);
  const [chanceText, setChanceText] = useState(hundredths(4_950));
  const [over, setOver] = useState(false);
  const [last, setLast] = useState<{ o: DiceOutcome; payout: number; bet: DiceBet } | null>(null);
  const [shownRoll, setShownRoll] = useState<number | null>(null);
  const [history, setHistory] = useState<{ roll: number; win: boolean }[]>([]);
  const [rolling, setRolling] = useState(false);
  const [fair, setFair] = useState<FairRef | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  useEffect(() => () => void (timer.current && clearInterval(timer.current)), []);

  const max = Math.min(INFO.maxBet!, g.balance);
  const target = diceTarget({ chance, over });

  const setChanceValue = (c: number) => {
    const v = Math.min(DICE_MAX_CHANCE, Math.max(DICE_MIN_CHANCE, Math.round(c)));
    setChance(v);
    setChanceText(hundredths(v));
  };

  const roll = async () => {
    if (rolling || g.busy) return;
    setRolling(true);
    sfx.click();
    const bet: DiceBet = { amount, chance, over };
    const res = await g.play(bet);
    if (!res) {
      setRolling(false);
      return;
    }
    const finish = () => {
      setShownRoll(res.outcome.roll);
      setLast({ o: res.outcome, payout: res.payout, bet });
      setHistory((h) => [res.outcome, ...h].slice(0, 20));
      if (res.fair) setFair(res.fair);
      setRolling(false);
      if (res.payout >= amount * 10) sfx.bigWin();
      else if (res.outcome.win) sfx.win();
      else sfx.lose();
    };
    if (reduced) return finish();
    // Défilement de nombres au hasard (purement visuel), puis le vrai tirage.
    const t0 = Date.now();
    timer.current = setInterval(() => {
      if (Date.now() - t0 >= ROLL_MS) {
        clearInterval(timer.current!);
        finish();
      } else {
        sfx.tick();
        setShownRoll(Math.floor(Math.random() * DICE_SIDES));
      }
    }, 60);
  };

  const tutorialSteps = [
    {
      text: 'Bienvenue aux dés ! Un nombre entre 0,00 et 99,99 est tiré. Tu gagnes s’il tombe du bon côté de ton seuil.',
    },
    {
      text: 'Règle ta chance de gagner avec la glissière : plus elle est faible, plus le gain est gros (×99 divisé par la chance).',
      done: chance !== 4_950 || history.length > 0,
    },
    { text: 'Choisis ta mise, puis « Lancer ».', done: history.length > 0 },
    {
      text: '« Plus de » inverse le côté gagnant, sans changer la chance. Tu peux t’entraîner gratuitement en cochant « Entraînement ».',
    },
  ];

  const pct = (n: number) => `${n / 100}%`;
  const winLeft = over ? target : 0;
  const winWidth = chance;

  return (
    <GameFrame
      gameId="dice"
      balance={g.balance}
      training={g.training}
      trainingLeft={g.trainingLeft}
      onTraining={g.setTraining}
      onTutorial={() => setTuto(true)}
      lastFair={fair}
      rules={<DiceRules />}
    >
      <Tutorial steps={tutorialSteps} open={tuto} onClose={() => setTuto(false)} />

      <div className="card flex flex-col gap-4 bg-lilac p-4 sm:p-6">
        <div
          aria-live="polite"
          data-testid="dice-result"
          className={`mx-auto grid min-h-24 min-w-48 place-items-center rounded-2xl border-3 border-ink px-6 font-display text-6xl font-bold shadow-pop ${
            !rolling && last ? (last.o.win ? 'bg-mint' : 'bg-coral') : 'bg-white'
          }`}
        >
          <span aria-hidden={rolling}>{shownRoll === null ? '–' : hundredths(shownRoll)}</span>
          {!rolling && last && (
            <span className="sr-only">
              {`Tirage ${hundredths(last.o.roll)} : ${last.o.win ? `gagné, ${formatChips(last.payout)} jetons` : 'perdu'}`}
            </span>
          )}
        </div>
        <p className="min-h-6 text-center font-bold" aria-hidden>
          {!rolling && last
            ? last.o.win
              ? `Gagné : ${formatChips(last.payout)}`
              : `Perdu (il fallait ${last.bet.over ? 'au moins' : 'moins de'} ${hundredths(diceTarget(last.bet))})`
            : ' '}
        </p>

        {/* Piste 0 → 100 : zone gagnante en vert, curseur du dernier tirage. */}
        <div className="relative px-1" aria-hidden>
          <div className="relative h-5 overflow-hidden rounded-full border-3 border-ink bg-coral">
            <div
              className="absolute inset-y-0 bg-mint"
              style={{ left: pct(winLeft), width: pct(winWidth) }}
            />
          </div>
          {shownRoll !== null && (
            <div
              className={`absolute -top-2 h-9 w-1.5 -translate-x-1/2 rounded-full bg-ink ${reduced ? '' : 'transition-[left] duration-100'}`}
              style={{ left: `calc(0.25rem + (100% - 0.5rem) * ${shownRoll / DICE_SIDES})` }}
            />
          )}
          <div className="mt-1 flex justify-between text-xs font-bold">
            <span>0</span>
            <span>25</span>
            <span>50</span>
            <span>75</span>
            <span>100</span>
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <label htmlFor="dice-chance" className="font-display font-bold">
            Chance de gagner : {hundredths(chance)} % · gain {multiplierText(chance)}
          </label>
          <input
            id="dice-chance"
            type="range"
            min={DICE_MIN_CHANCE}
            max={DICE_MAX_CHANCE}
            step={50}
            value={chance}
            disabled={rolling}
            aria-valuetext={`${hundredths(chance)} %`}
            onChange={(e) => setChanceValue(Number(e.target.value))}
            className="h-8 w-full accent-ink"
          />
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <label className="flex flex-col gap-1">
            <span className="text-sm font-bold">Chance (%)</span>
            <input
              className="field"
              inputMode="decimal"
              value={chanceText}
              disabled={rolling}
              onChange={(e) => setChanceText(e.target.value)}
              onBlur={() => {
                const v = Number(chanceText.replace(',', '.'));
                setChanceValue(Number.isFinite(v) ? v * 100 : chance);
              }}
            />
          </label>
          <div className="flex flex-col gap-1">
            <span className="text-sm font-bold" id="dice-side">
              Je gagne si le tirage est
            </span>
            <div role="group" aria-labelledby="dice-side" className="flex gap-1">
              {[false, true].map((o) => (
                <button
                  key={String(o)}
                  type="button"
                  aria-pressed={over === o}
                  disabled={rolling}
                  className={`btn flex-1 whitespace-nowrap !px-2 text-sm sm:text-base ${over === o ? 'btn-ink' : ''}`}
                  onClick={() => {
                    sfx.click();
                    setOver(o);
                  }}
                >
                  {o ? 'Plus de' : 'Moins de'}
                </button>
              ))}
            </div>
          </div>
          <p className="col-span-2 self-end text-sm font-bold sm:col-span-1">
            {over ? 'au moins' : 'moins de'} {hundredths(target)} · si je gagne :{' '}
            {formatChips(dicePayout(amount, chance))}
          </p>
        </div>
      </div>

      <BetAmount value={amount} onChange={setAmount} max={max} disabled={rolling} />
      <button
        type="button"
        className="btn btn-ink !min-h-14 text-lg"
        disabled={rolling || g.busy || amount > max || !!g.me?.responsible?.block}
        onClick={() => void roll()}
      >
        {rolling ? 'Lancer…' : `Lancer · ${formatChips(amount)}`}
      </button>

      {history.length > 0 && (
        <div>
          <h2 className="mb-1 text-sm font-bold">Derniers tirages</h2>
          <ol className="flex flex-wrap gap-1" aria-label="Derniers tirages">
            {history.map((h, i) => (
              <li
                key={i}
                className={`rounded-full border-2 border-ink px-2 text-xs font-bold ${h.win ? 'bg-mint' : 'bg-coral'}`}
              >
                {hundredths(h.roll)}
                <span className="sr-only">{h.win ? ', gagné' : ', perdu'}</span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </GameFrame>
  );
}

function DiceRules() {
  return (
    <>
      <p>
        Un nombre de 0,00 à 99,99 est tiré : 10 000 valeurs, toutes aussi probables. Tu choisis ta
        chance de gagner, de 1 % à 98 % au centième près, et le côté gagnant :
      </p>
      <ul>
        <li>« Moins de » : tu gagnes si le tirage est strictement sous ta chance.</li>
        <li>« Plus de » : tu gagnes si le tirage est au moins égal à 100 moins ta chance.</li>
        <li>
          Gain = mise × 99 ÷ chance (en %), arrondi au jeton inférieur. Exemple : 49,5 % de chance
          paie ×2.
        </li>
      </ul>
      <p>
        Le retour au joueur est de 99 % pour toutes les chances, avant l’arrondi du gain au jeton
        inférieur (qui le réduit d’autant moins que la mise est grande). Le tirage est fixé avant ta
        mise par{' '}
        <a className="font-bold underline" href="/verifier?jeu=dice">
          un calcul vérifiable
        </a>
        .
      </p>
    </>
  );
}
