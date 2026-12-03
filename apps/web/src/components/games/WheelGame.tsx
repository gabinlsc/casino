'use client';

import {
  WHEELS,
  WHEEL_RISKS,
  WHEEL_RISK_NAMES,
  gameById,
  wheelPayout,
  type FairRef,
  type WheelBet,
  type WheelOutcome,
  type WheelRisk,
} from '@casino/shared';
import { useEffect, useRef, useState } from 'react';
import { BetAmount } from '@/components/game/BetAmount';
import { GameFrame } from '@/components/game/GameFrame';
import { Tutorial, useTutorial } from '@/components/game/Tutorial';
import { formatChips } from '@/lib/format';
import { useGame } from '@/lib/game';
import { useReducedMotion } from '@/lib/reduced-motion';
import { sfx } from '@/lib/sound';

const INFO = gameById('wheel')!;
const SPIN_MS = 3_000;
const FILL: Record<number, string> = {
  0: '#FFFDF0',
  12: '#8FD3FF',
  15: '#7BE0AD',
  20: '#FFD84D',
  48: '#FF9478',
  297: '#C3A6FF',
};
const mult = (m: number) => `×${(m / 10).toLocaleString('fr-FR')}`;

/** Point du cercle de rayon r à l'angle a (degrés, sens horaire depuis le haut). */
const pt = (r: number, a: number) => {
  const t = (a * Math.PI) / 180;
  return `${(r * Math.sin(t)).toFixed(3)} ${(-r * Math.cos(t)).toFixed(3)}`;
};

function Wheel({
  risk,
  rotation,
  animate,
}: {
  risk: WheelRisk;
  rotation: number;
  animate: boolean;
}) {
  const w = WHEELS[risk];
  const step = 360 / w.length;
  return (
    <div className="relative mx-auto aspect-square w-full max-w-sm">
      {/* Repère fixe en haut. */}
      <svg
        viewBox="-10 0 20 18"
        className="absolute left-1/2 top-0 z-10 h-8 w-8 -translate-x-1/2 -translate-y-1"
        aria-hidden
      >
        <path d="M -8 1 L 8 1 L 0 16 Z" fill="#111" stroke="#FFFDF0" strokeWidth="1.5" />
      </svg>
      <svg
        viewBox="-104 -104 208 208"
        className="h-full w-full"
        style={{
          transform: `rotate(${rotation}deg)`,
          transition: animate ? `transform ${SPIN_MS}ms cubic-bezier(0.15, 0.85, 0.25, 1)` : 'none',
        }}
        aria-hidden
      >
        <circle r="102" fill="#111" />
        {w.map((m, i) => (
          <path
            key={i}
            d={`M 0 0 L ${pt(98, i * step)} A 98 98 0 0 1 ${pt(98, (i + 1) * step)} Z`}
            fill={FILL[m]}
            stroke="#111"
            strokeWidth="1.5"
          />
        ))}
        {w.length <= 20 &&
          w.map((m, i) => {
            const a = (i + 0.5) * step;
            const [x, y] = pt(74, a).split(' ').map(Number);
            return (
              <text
                key={`t${i}`}
                x={x}
                y={y}
                fontSize={w.length > 10 ? 9 : 12}
                fontWeight="700"
                textAnchor="middle"
                dominantBaseline="central"
                transform={`rotate(${a} ${x} ${y})`}
                fill="#111"
              >
                {(m / 10).toLocaleString('fr-FR')}
              </text>
            );
          })}
        <circle r="22" fill="#FFFDF0" stroke="#111" strokeWidth="3" />
      </svg>
    </div>
  );
}

export function WheelGame() {
  const g = useGame<WheelBet, WheelOutcome>('wheel');
  const reduced = useReducedMotion();
  const [tuto, setTuto] = useTutorial('wheel');
  const [amount, setAmount] = useState(10);
  const [risk, setRisk] = useState<WheelRisk>('medium');
  const [rotation, setRotation] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [last, setLast] = useState<{ o: WheelOutcome; payout: number } | null>(null);
  const [history, setHistory] = useState<number[]>([]);
  const [fair, setFair] = useState<FairRef | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  const max = Math.min(INFO.maxBet!, g.balance);
  const wheel = WHEELS[risk];
  const legend = [...new Set(wheel)].sort((a, b) => a - b);

  const pickRisk = (r: WheelRisk) => {
    if (spinning || r === risk) return;
    sfx.click();
    setRisk(r);
    setRotation(0);
    setLast(null);
  };

  const spin = async () => {
    if (spinning || g.busy) return;
    setSpinning(true);
    setLast(null);
    sfx.click();
    const res = await g.play({ amount, risk });
    if (!res) {
      setSpinning(false);
      return;
    }
    // La case tirée s'arrête sous le repère, après quelques tours.
    const center = (res.outcome.index + 0.5) * (360 / wheel.length);
    setRotation((r) => {
      const target = (((-center - r) % 360) + 360) % 360;
      return r + (reduced ? 0 : 4 * 360) + target;
    });
    const finish = () => {
      setSpinning(false);
      setLast({ o: res.outcome, payout: res.payout });
      setHistory((h) => [res.outcome.multiplier, ...h].slice(0, 20));
      if (res.fair) setFair(res.fair);
      if (res.outcome.multiplier >= 100) sfx.bigWin();
      else if (res.payout > amount) sfx.win();
      else sfx.lose();
    };
    if (reduced) finish();
    else timer.current = setTimeout(finish, SPIN_MS + 100);
  };

  const tutorialSteps = [
    {
      text: 'Bienvenue à la roue ! Elle tourne et s’arrête sur une case au hasard : ta mise est multipliée par le nombre de la case.',
    },
    {
      text: 'Choisis ton risque : « Faible » gagne souvent mais peu, « Élevé » presque jamais mais ×29,7.',
      done: risk !== 'medium' || history.length > 0,
    },
    { text: 'Choisis ta mise, puis « Tourner ».', done: history.length > 0 },
    {
      text: 'Sur chaque roue, la moyenne des cases vaut 0,99 : le retour est de 99 %. Tu peux t’entraîner gratuitement en cochant « Entraînement ».',
    },
  ];

  return (
    <GameFrame
      gameId="wheel"
      balance={g.balance}
      training={g.training}
      trainingLeft={g.trainingLeft}
      onTraining={g.setTraining}
      onTutorial={() => setTuto(true)}
      lastFair={fair}
      rules={<WheelRules />}
    >
      <Tutorial steps={tutorialSteps} open={tuto} onClose={() => setTuto(false)} />

      <div className="card grid gap-4 overflow-hidden bg-peach p-4 sm:grid-cols-2 sm:items-center sm:p-6">
        <div className="flex flex-col gap-3">
          <Wheel risk={risk} rotation={rotation} animate={!reduced} />
          <div
            aria-live="polite"
            data-testid="wheel-result"
            className="min-h-8 text-center font-display text-2xl font-bold"
          >
            {last &&
              (last.payout > 0
                ? `${mult(last.o.multiplier)} : ${formatChips(last.payout)}`
                : `${mult(0)} : perdu`)}
          </div>
        </div>
        <div className="flex flex-col gap-3">
          <div>
            <span id="wheel-risk" className="font-display font-bold">
              Risque
            </span>
            <div role="group" aria-labelledby="wheel-risk" className="mt-1 flex gap-1.5">
              {WHEEL_RISKS.map((r) => (
                <button
                  key={r}
                  type="button"
                  aria-pressed={risk === r}
                  disabled={spinning}
                  onClick={() => pickRisk(r)}
                  className={`btn flex-1 !px-2 ${risk === r ? 'btn-ink' : ''}`}
                >
                  {WHEEL_RISK_NAMES[r]}
                </button>
              ))}
            </div>
          </div>
          <ul className="grid grid-cols-2 gap-1.5 text-sm" aria-label="Cases de la roue">
            {legend.map((m) => {
              const n = wheel.filter((x) => x === m).length;
              return (
                <li
                  key={m}
                  className="flex items-center gap-2 rounded-lg border-2 border-ink bg-white px-2 py-1"
                >
                  <span
                    className="h-4 w-4 shrink-0 rounded-full border-2 border-ink"
                    style={{ background: FILL[m] }}
                    aria-hidden
                  />
                  <strong>{mult(m)}</strong>
                  <span className="ml-auto">
                    {n} sur {wheel.length}
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="text-sm font-bold">
            Gain possible : jusqu’à {formatChips(wheelPayout(amount, Math.max(...wheel)))}
          </p>
        </div>
      </div>

      <BetAmount value={amount} onChange={setAmount} max={max} disabled={spinning} />
      <button
        type="button"
        className="btn btn-ink !min-h-14 text-lg"
        disabled={spinning || g.busy || amount > max || !!g.me?.responsible?.block}
        onClick={() => void spin()}
      >
        {spinning ? 'La roue tourne…' : `Tourner · ${formatChips(amount)}`}
      </button>

      {history.length > 0 && (
        <div>
          <h2 className="mb-1 text-sm font-bold">Derniers tours</h2>
          <ol className="flex flex-wrap gap-1" aria-label="Derniers tours">
            {history.map((m, i) => (
              <li
                key={i}
                className="rounded-full border-2 border-ink px-2 text-xs font-bold"
                style={{ background: FILL[m] }}
              >
                {mult(m)}
              </li>
            ))}
          </ol>
        </div>
      )}
    </GameFrame>
  );
}

function WheelRules() {
  return (
    <>
      <p>
        La roue s’arrête sur une case tirée au hasard, toutes les cases ayant la même chance. Ta
        mise est multipliée par le nombre inscrit sur la case (×0 : perdue), et le gain est arrondi
        au jeton inférieur.
      </p>
      <ul>
        <li>Faible, 10 cases : 2 × 0, 7 × 1,2, 1 × 1,5.</li>
        <li>Moyen, 20 cases : 10 × 0, 6 × 1,5, 3 × 2, 1 × 4,8.</li>
        <li>Élevé, 30 cases : 29 × 0, 1 × 29,7.</li>
      </ul>
      <p>
        Sur chaque roue, la moyenne des cases vaut exactement 0,99 : le retour au joueur est de 99
        %, avant l’arrondi du gain. La case est fixée avant ta mise par{' '}
        <a className="font-bold underline" href="/verifier?jeu=wheel">
          un calcul vérifiable
        </a>
        .
      </p>
    </>
  );
}
