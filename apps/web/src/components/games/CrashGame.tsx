'use client';

import {
  CRASH_GROWTH_PER_MS,
  CRASH_MAX,
  CRASH_MIN_CASHOUT,
  crashMultiplierAt,
  crashPayout,
  gameById,
  type CrashBet,
  type CrashView,
  type FairRef,
} from '@casino/shared';
import { useEffect, useRef, useState } from 'react';
import { BetAmount } from '@/components/game/BetAmount';
import { GameFrame } from '@/components/game/GameFrame';
import { Tutorial, useTutorial } from '@/components/game/Tutorial';
import { formatChips } from '@/lib/format';
import { useStepGame } from '@/lib/game';
import { SymbolIcon } from './slot-symbols';
import { useReducedMotion } from '@/lib/reduced-motion';
import { sfx } from '@/lib/sound';

const INFO = gameById('crash')!;
const x = (m: number) => `×${(m / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2 })}`;

/** Courbe : temps en abscisse (au moins 8 s), multiplicateur en ordonnée (au moins ×2). */
function Curve({ ms, m, crashed }: { ms: number; m: number; crashed: boolean }) {
  const W = 320;
  const H = 180;
  const tMax = Math.max(8_000, ms * 1.15);
  const mMax = Math.max(2, (m / 100) * 1.15);
  const px = (t: number) => 28 + (t / tMax) * (W - 36);
  const py = (v: number) => H - 20 - ((v - 1) / (mMax - 1)) * (H - 32);
  const pts = Array.from({ length: 48 }, (_, i) => {
    const t = (ms * i) / 47;
    return `${px(t).toFixed(1)},${py(Math.min(m / 100, Math.exp(CRASH_GROWTH_PER_MS * t))).toFixed(1)}`;
  });
  const ticks = [1, ...[1.5, 2, 5, 10, 50, 100, 500, 1000].filter((v) => v < mMax)].slice(-4);
  const head = pts.at(-1)!.split(',').map(Number);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="mx-auto w-full max-w-xl" aria-hidden>
      {ticks.map((v) => (
        <g key={v}>
          <line x1={28} x2={W - 6} y1={py(v)} y2={py(v)} stroke="#FBF5E8" strokeOpacity={0.2} />
          <text x={2} y={py(v) + 4} fontSize={10} fill="#FBF5E8" fontWeight="700">
            ×{v.toLocaleString('fr-FR')}
          </text>
        </g>
      ))}
      <polyline
        points={pts.join(' ')}
        fill="none"
        stroke={crashed ? '#F08A6E' : '#EFBE4F'}
        strokeWidth={4}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {crashed ? (
        <circle cx={head[0]} cy={head[1]} r={7} fill="#F08A6E" />
      ) : (
        <svg x={head[0]! - 8} y={head[1]! - 20} width={28} height={28} viewBox="0 0 48 48">
          <SymbolIcon id="fusee" className="" />
        </svg>
      )}
    </svg>
  );
}

export function CrashGame() {
  const g = useStepGame<CrashBet, CrashView>('crash');
  const reduced = useReducedMotion();
  const [tuto, setTuto] = useTutorial('crash');
  const [amount, setAmount] = useState(10);
  const [autoOn, setAutoOn] = useState(false);
  const [autoText, setAutoText] = useState('2,00');
  const [now, setNow] = useState(0);
  const [history, setHistory] = useState<number[]>([]);
  const [rounds, setRounds] = useState(0);
  const [fair, setFair] = useState<FairRef | null>(null);
  const t0 = useRef<number | null>(null);
  const actRef = useRef(g.act);
  actRef.current = g.act;

  const round = g.round;
  const view = round?.view ?? null;
  const flying = !!round && !round.done;
  const auto = Math.round(Number(autoText.replace(',', '.')) * 100);
  const autoValid = Number.isInteger(auto) && auto >= CRASH_MIN_CASHOUT && auto <= CRASH_MAX;

  // Horloge locale de la courbe, calée sur le temps écoulé annoncé par le serveur.
  useEffect(() => {
    if (flying && t0.current === null) t0.current = performance.now() - view!.elapsed;
  }, [flying, view]);
  const elapsed = t0.current === null ? 0 : Math.max(0, now - t0.current);
  const live = crashMultiplierAt(elapsed);
  const crash = round?.done ? view!.crash! : null;
  // Après la fin, la courbe finit sa montée jusqu'au point de crash, puis s'arrête.
  const shown = crash !== null ? Math.min(live, crash) : live;
  const crashed = crash !== null && live >= crash;
  const animating = flying || (crash !== null && !crashed && t0.current !== null);

  useEffect(() => {
    if (!animating) return;
    let id = 0;
    const tick = () => {
      setNow(performance.now());
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [animating]);

  // Attente de la fin (crash ou cible automatique), requête après requête, tant que la partie dure.
  useEffect(() => {
    if (!flying) return;
    let alive = true;
    void (async () => {
      while (alive) {
        const r = await actRef.current({ cashout: false }, 0, true);
        if (!alive || r?.done) return;
        await new Promise((res) => setTimeout(res, r ? 0 : 400));
      }
    })();
    return () => {
      alive = false;
    };
  }, [flying]);

  // Fin de partie : son, historique, équité.
  const prevDone = useRef(true);
  useEffect(() => {
    if (!round) return;
    if (round.done && !prevDone.current) {
      setRounds((n) => n + 1);
      setHistory((h) => [round.view.crash!, ...h].slice(0, 20));
      if (round.fair) setFair(round.fair);
      if (round.view.cashout !== null && round.view.cashout >= 1_000) sfx.bigWin();
      else if (round.view.cashout !== null) sfx.win();
      else sfx.lose();
    }
    prevDone.current = round.done;
  }, [round]);

  const bet = async () => {
    if (g.busy || flying || (autoOn && !autoValid)) return;
    sfx.click();
    t0.current = null;
    setNow(performance.now());
    await g.start({ amount, auto: autoOn ? auto : null });
  };

  const cashout = async () => {
    if (!flying) return;
    sfx.coins();
    await g.act({ cashout: true }, 0);
  };

  const tutorialSteps = [
    {
      text: 'Bienvenue au crash ! Le multiplicateur part de ×1,00 et grimpe… jusqu’à s’écraser, à un moment tiré d’avance.',
    },
    { text: 'Choisis ta mise, puis « Miser » : la courbe démarre.', done: flying || rounds > 0 },
    {
      text: 'Clique « Encaisser » avant le crash pour gagner ta mise × le multiplicateur. Trop tard : la mise est perdue.',
      done: rounds > 0,
    },
    {
      text: 'L’encaissement automatique encaisse pour toi à la cible choisie. Quelle que soit ta façon de jouer, le retour est de 99 %.',
    },
  ];

  const result =
    round?.done && view
      ? view.cashout !== null
        ? `Encaissé à ${x(view.cashout)} : ${formatChips(round.payout!)} jetons`
        : `Perdu : crash à ${x(view.crash!)}`
      : null;

  return (
    <GameFrame
      gameId="crash"
      balance={g.balance}
      training={g.training}
      trainingLeft={g.trainingLeft}
      onTraining={g.setTraining}
      onTutorial={() => setTuto(true)}
      lastFair={fair}
      rules={<CrashRules />}
    >
      <Tutorial steps={tutorialSteps} open={tuto} onClose={() => setTuto(false)} />

      <div className="relative flex flex-col gap-2 overflow-hidden rounded-[22px] border-8 border-wood bg-ink p-3 sm:rounded-[34px] sm:border-[12px] sm:p-5">
        {!reduced && round && <Curve ms={elapsed} m={shown} crashed={crashed} />}
        <div
          className={`${!reduced && round ? 'absolute left-1/2 top-6 -translate-x-1/2' : 'py-6'} text-center`}
        >
          <p
            className={`text-5xl font-bold sm:text-6xl ${crashed ? 'text-[#F79C83]' : ''}`}
            data-testid="crash-multiplier"
            aria-hidden
          >
            {round ? x(round.done && crashed ? crash : shown) : '×1,00'}
          </p>
          {crashed && <p className="text-xl font-bold text-[#F79C83]">Crash !</p>}
        </div>
        <p aria-live="polite" data-testid="crash-result" className="min-h-7 text-center font-bold">
          {result ?? (flying && view?.auto ? `Encaissement automatique à ${x(view.auto)}` : '')}
        </p>
      </div>

      {flying ? (
        <button
          type="button"
          className="btn btn-main !min-h-16 text-xl"
          disabled={g.busy || live < CRASH_MIN_CASHOUT}
          onClick={() => void cashout()}
        >
          Encaisser · {formatChips(crashPayout(view!.amount, Math.max(live, CRASH_MIN_CASHOUT)))}
        </button>
      ) : (
        <>
          <BetAmount value={amount} onChange={setAmount} max={Math.min(INFO.maxBet!, g.balance)} />
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex min-h-11 items-center gap-2.5 font-bold">
              <input
                type="checkbox"
                className="h-6 w-6 accent-brass"
                checked={autoOn}
                onChange={(e) => setAutoOn(e.target.checked)}
              />
              Encaissement automatique
            </label>
            {autoOn && (
              <label className="flex items-center gap-2">
                <span className="text-sm font-bold">à ×</span>
                <input
                  className="field w-28"
                  inputMode="decimal"
                  value={autoText}
                  aria-label="Cible d’encaissement automatique"
                  aria-invalid={!autoValid}
                  onChange={(e) => setAutoText(e.target.value)}
                />
              </label>
            )}
            {autoOn && !autoValid && (
              <p role="status" className="text-sm font-bold">
                Cible de ×1,01 à ×1 000.
              </p>
            )}
          </div>
          <button
            type="button"
            className="btn btn-main !min-h-14 text-lg"
            disabled={
              g.busy ||
              amount > Math.min(INFO.maxBet!, g.balance) ||
              (autoOn && !autoValid) ||
              !!g.me?.responsible?.block
            }
            onClick={() => void bet()}
          >
            Miser · {formatChips(amount)}
          </button>
        </>
      )}

      {history.length > 0 && (
        <div>
          <h2 className="mb-1 text-sm font-bold">Derniers crashs</h2>
          <ol className="flex flex-wrap gap-1" aria-label="Derniers crashs">
            {history.map((c, i) => (
              <li
                key={i}
                className={`rounded px-2 py-0.5 text-sm font-bold ${c >= 200 ? 'bg-gain' : 'bg-loss'}`}
              >
                {x(c)}
              </li>
            ))}
          </ol>
        </div>
      )}
    </GameFrame>
  );
}

function CrashRules() {
  return (
    <>
      <p>
        Le multiplicateur part de ×1,00 et grimpe de plus en plus vite (×2 en 7 secondes, ×10 en 23
        secondes) jusqu’au point de crash, tiré avant ta mise. Encaisse avant : tu gagnes ta mise ×
        le multiplicateur, arrondi au jeton inférieur. Après : la mise est perdue.
      </p>
      <ul>
        <li>
          C’est l’horloge du serveur qui compte : le multiplicateur encaissé est celui de l’instant
          où ta demande arrive.
        </li>
        <li>
          On ne peut pas encaisser avant ×1,01. Environ 1 partie sur 100 s’écrase tout de suite.
        </li>
        <li>
          L’encaissement automatique encaisse à ta cible (de ×1,01 à ×1 000) si le crash ne l’a pas
          devancée, même si tu fermes la page.
        </li>
        <li>
          Le multiplicateur plafonne à ×1 000 : une partie qui l’atteint est encaissée d’office.
        </li>
      </ul>
      <p>
        Pour toute cible x, la courbe l’atteint avec une probabilité de 0,99 / x : le retour au
        joueur est exactement 99 %, quelle que soit ta façon d’encaisser. Le point de crash est fixé
        avant ta mise par{' '}
        <a className="font-bold underline" href="/verifier?jeu=crash">
          un calcul vérifiable
        </a>
        .
      </p>
    </>
  );
}
