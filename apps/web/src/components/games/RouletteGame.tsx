'use client';

import {
  gameById,
  pocketColor,
  type FairRef,
  type RouletteBet,
  type RouletteOutcome,
} from '@casino/shared';
import { useRef, useState } from 'react';
import { ChipPicker } from '@/components/game/ChipPicker';
import { GameFrame } from '@/components/game/GameFrame';
import { Tutorial, useTutorial } from '@/components/game/Tutorial';
import { formatChips } from '@/lib/format';
import { useGame } from '@/lib/game';
import { useReducedMotion } from '@/lib/reduced-motion';
import { sfx } from '@/lib/sound';
import { RouletteWheel, pocketAngle } from './RouletteWheel';
import { OUTSIDE, RouletteBoard, RouletteHistory, totalOf, type Bets } from './RouletteBoard';

const INFO = gameById('roulette')!;
const SPIN_MS = 3_200;

const total = totalOf;

export function RouletteGame() {
  const g = useGame<RouletteBet, RouletteOutcome>('roulette');
  const reduced = useReducedMotion();
  const [tuto, setTuto] = useTutorial('roulette');
  const [chip, setChip] = useState(10);
  const [bets, setBets] = useState<Bets>({});
  const [lastBets, setLastBets] = useState<Bets>({});
  const [rotation, setRotation] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [result, setResult] = useState<{ pocket: number; net: number; payout: number } | null>(
    null,
  );
  const [history, setHistory] = useState<number[]>([]);
  const [spins, setSpins] = useState(0);
  const [fair, setFair] = useState<FairRef | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const wheelBox = useRef<HTMLDivElement>(null);

  const stake = total(bets);
  const max = Math.min(INFO.maxBet!, g.balance);
  const add = (key: string) => {
    if (spinning) return;
    if (stake + chip > max) return;
    sfx.chip();
    setBets((b) => ({ ...b, [key]: (b[key] ?? 0) + chip }));
  };

  const launch = async () => {
    if (!stake || spinning) return;
    setSpinning(true);
    setResult(null);
    const placed = bets;
    const res = await g.play({
      bets: Object.entries(placed).map(([key, amount]) => ({ key, amount })),
    });
    if (!res) {
      setSpinning(false);
      return;
    }
    // Sur téléphone, le cylindre est au-dessus du tapis : on le ramène à l'écran.
    wheelBox.current?.scrollIntoView({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' });
    const pocket = res.outcome.pocket;
    const target = -pocketAngle(pocket);
    // Au moins 5 tours, puis la case tirée s'arrête sous le repère.
    setRotation((r) => r + (reduced ? 0 : 5 * 360) + ((((target - r) % 360) + 360) % 360));
    if (!reduced) {
      for (let i = 0; i < 14; i++) setTimeout(sfx.tick, i * i * 14);
    }
    clearTimeout(timer.current);
    timer.current = setTimeout(
      () => {
        setSpinning(false);
        setResult({ pocket, payout: res.payout, net: res.payout - res.stake });
        setHistory((h) => [pocket, ...h].slice(0, 12));
        setSpins((s) => s + 1);
        if (res.fair) setFair(res.fair);
        setLastBets(placed);
        setBets({});
        if (res.payout >= res.stake * 10) sfx.bigWin();
        else if (res.payout > 0) sfx.win();
        else sfx.lose();
      },
      reduced ? 50 : SPIN_MS,
    );
  };

  const tutorialSteps = [
    {
      text: 'Bienvenue à la roulette européenne ! Une bille tombe dans une des 37 cases (0 à 36). Tu paries sur où elle va s’arrêter.',
    },
    {
      text: 'Choisis la valeur de ton jeton juste au-dessus du tapis, puis pose un jeton sur « Rouge » : si la bille tombe sur un numéro rouge, tu doubles ta mise.',
      done: !!bets[OUTSIDE.evens[2]!.key] || spins > 0,
    },
    {
      text: 'Ajoute un « plein » : touche un numéro du tapis. S’il sort, il rapporte 35 fois ta mise.',
      done: Object.keys(bets).some((k) => !k.includes('-')) || spins > 0,
    },
    { text: 'Lance la bille !', done: spins > 0 },
    {
      text: 'Bravo ! Le zéro est vert : il fait perdre les mises « Rouge », « Pair », etc. Les « Mises spéciales » couvrent 2 à 6 numéros voisins. Tu peux t’entraîner gratuitement en cochant « Entraînement ».',
    },
  ];

  return (
    <GameFrame
      gameId="roulette"
      balance={g.balance}
      training={g.training}
      trainingLeft={g.trainingLeft}
      onTraining={g.setTraining}
      onTutorial={() => setTuto(true)}
      lastFair={fair}
      rules={<RouletteRules />}
    >
      <Tutorial steps={tutorialSteps} open={tuto} onClose={() => setTuto(false)} />
      <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:grid-cols-[minmax(0,5fr)_minmax(0,11fr)] lg:gap-6">
        <div className="flex flex-col gap-3">
          <div className="felt scroll-mt-4 p-4" ref={wheelBox}>
            <RouletteWheel
              rotation={rotation}
              durationMs={reduced ? 0 : SPIN_MS}
              result={spinning ? null : (result?.pocket ?? null)}
            />
          </div>
          <div aria-live="polite" className="min-h-14">
            {result && (
              <p
                className={`card-sm p-3 text-center text-lg font-bold ${
                  result.payout > 0 ? 'bg-gain' : ''
                }`}
              >
                {result.pocket} {pocketColor(result.pocket)} ·{' '}
                {result.payout > 0
                  ? `gagné ${formatChips(result.payout)} (${result.net >= 0 ? '+' : '−'}${formatChips(Math.abs(result.net))})`
                  : 'perdu'}
              </p>
            )}
          </div>
          <RouletteHistory history={history} />
        </div>

        <div className="flex flex-col gap-3">
          <ChipPicker value={chip} onChange={setChip} max={INFO.maxBet!} />
          <RouletteBoard
            bets={bets}
            chip={chip}
            disabled={spinning}
            pocket={spinning ? null : (result?.pocket ?? null)}
            onAdd={add}
          />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn"
              disabled={spinning || !stake}
              onClick={() => setBets({})}
            >
              Effacer
            </button>
            <button
              type="button"
              className="btn"
              disabled={spinning || !stake || stake * 2 > max}
              onClick={() =>
                setBets((b) => Object.fromEntries(Object.entries(b).map(([k, v]) => [k, v * 2])))
              }
            >
              Doubler
            </button>
            <button
              type="button"
              className="btn"
              disabled={spinning || !!stake || !total(lastBets) || total(lastBets) > max}
              onClick={() => setBets(lastBets)}
            >
              Rejouer la mise
            </button>
            <button
              type="button"
              className="btn btn-main ml-auto"
              disabled={spinning || g.busy || !stake || stake > max || !!g.me?.responsible?.block}
              onClick={() => void launch()}
            >
              {spinning ? 'La bille tourne…' : `Lancer · ${formatChips(stake)}`}
            </button>
          </div>
        </div>
      </div>
    </GameFrame>
  );
}

function RouletteRules() {
  return (
    <>
      <p>
        Roulette européenne : 37 cases, de 0 à 36, un seul zéro. Tu poses tes jetons, la bille est
        lancée, et chaque mise qui couvre la case tirée est payée. Le zéro fait perdre les chances
        simples (rouge, noir, pair, impair, manque, passe).
      </p>
      <ul>
        <li>Plein (1 numéro) : 35 contre 1</li>
        <li>Cheval (2 numéros voisins) : 17 contre 1</li>
        <li>Transversale (une ligne de 3, ou 0-1-2, 0-2-3) : 11 contre 1</li>
        <li>Carré (4 numéros, ou 0-1-2-3) : 8 contre 1</li>
        <li>Sixain (2 lignes, 6 numéros) : 5 contre 1</li>
        <li>Colonne ou douzaine (12 numéros) : 2 contre 1</li>
        <li>Rouge, noir, pair, impair, 1-18, 19-36 : 1 contre 1</li>
      </ul>
      <p>
        Chaque mise rend en moyenne 36/37 de ce qui est misé : le retour au joueur est le même pour
        toutes les mises. Le numéro est tiré par{' '}
        <a className="font-bold underline" href="/verifier?jeu=roulette">
          un calcul vérifiable
        </a>{' '}
        à partir de ta graine.
      </p>
    </>
  );
}
