'use client';

import {
  PLINKO_MAX_ROWS,
  PLINKO_MIN_ROWS,
  PLINKO_RISKS,
  PLINKO_RISK_NAMES,
  PLINKO_TABLES,
  gameById,
  plinkoRtp,
  type FairRef,
  type PlinkoBet,
  type PlinkoOutcome,
  type PlinkoRisk,
} from '@casino/shared';
import { useEffect, useRef, useState } from 'react';
import { BetAmount } from '@/components/game/BetAmount';
import { GameFrame } from '@/components/game/GameFrame';
import { Tutorial, useTutorial } from '@/components/game/Tutorial';
import { formatChips } from '@/lib/format';
import { useGame } from '@/lib/game';
import { useReducedMotion } from '@/lib/reduced-motion';
import { sfx } from '@/lib/sound';

const INFO = gameById('plinko')!;
const STEP_MS = 110;
const MAX_BALLS = 5;
const W = 400;
const mult = (m: number) => (m / 100).toLocaleString('fr-FR');
const pct = (r: number) => `${(r * 100).toLocaleString('fr-FR', { maximumFractionDigits: 4 })} %`;
const slotColor = (m: number) =>
  m >= 1_000 ? '#FF9478' : m >= 200 ? '#FFC9A8' : m >= 100 ? '#FFD84D' : '#8FD3FF';

interface Ball {
  id: number;
  path: number[];
  step: number;
  slot: number;
  multiplier: number;
  payout: number;
  amount: number;
}

function geometry(rows: number) {
  const s = W / (rows + 2);
  const rowH = s * 0.86;
  const top = s * 0.9;
  const slotY = top + rows * rowH;
  return { s, rowH, top, slotY, H: slotY + s * 0.95 };
}

/** Position de la bille après `k` rebonds (k = 0 : premier clou ; k = rows : dans sa case). */
function ballPos(path: number[], k: number, rows: number) {
  const { s, rowH, top, slotY } = geometry(rows);
  const rights = path.slice(0, k).reduce((a, b) => a + b, 0);
  const x = W / 2 + (rights - k / 2) * s;
  const y = k >= rows ? slotY + s * 0.35 : top + k * rowH - s * 0.28;
  return { x, y };
}

function Board({
  rows,
  risk,
  balls,
  flash,
}: {
  rows: number;
  risk: PlinkoRisk;
  balls: Ball[];
  flash: Set<number>;
}) {
  const { s, rowH, top, slotY, H } = geometry(rows);
  const table = PLINKO_TABLES[risk][rows]!;
  const pegR = Math.max(2.2, s * 0.1);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" aria-hidden>
      {Array.from({ length: rows }, (_, r) =>
        Array.from({ length: r + 3 }, (_, j) => (
          <circle
            key={`${r}-${j}`}
            cx={W / 2 + (j - (r + 2) / 2) * s}
            cy={top + r * rowH}
            r={pegR}
            fill="#FFFDF0"
          />
        )),
      )}
      {table.map((m, i) => {
        const x = W / 2 + (i - rows / 2) * s;
        const on = flash.has(i);
        return (
          <g key={i} transform={`translate(${x} ${slotY + s * 0.45})`}>
            <rect
              x={-s * 0.46}
              y={-s * 0.36}
              width={s * 0.92}
              height={s * 0.72}
              rx={s * 0.12}
              fill={slotColor(m)}
              stroke="#111"
              strokeWidth={on ? 3 : 1.5}
              transform={on ? 'translate(0 3)' : undefined}
            />
            <text
              y={on ? 3 : 0}
              textAnchor="middle"
              dominantBaseline="central"
              fontSize={Math.min(13, (s * 0.92) / Math.max(2.4, mult(m).length * 0.62))}
              fontWeight="700"
              fill="#111"
            >
              {mult(m)}
            </text>
          </g>
        );
      })}
      {balls.map((b) => {
        const p = ballPos(b.path, b.step, rows);
        return (
          <circle
            key={b.id}
            cx={0}
            cy={0}
            r={Math.max(4, s * 0.2)}
            fill="#FFD84D"
            stroke="#111"
            strokeWidth="2"
            style={{
              transform: `translate(${p.x}px, ${p.y}px)`,
              transition: `transform ${STEP_MS}ms ease-in`,
            }}
          />
        );
      })}
    </svg>
  );
}

export function PlinkoGame() {
  const g = useGame<PlinkoBet, PlinkoOutcome>('plinko');
  const reduced = useReducedMotion();
  const [tuto, setTuto] = useTutorial('plinko');
  const [amount, setAmount] = useState(10);
  const [rows, setRows] = useState(12);
  const [risk, setRisk] = useState<PlinkoRisk>('medium');
  const [balls, setBalls] = useState<Ball[]>([]);
  const [flash, setFlash] = useState<Set<number>>(new Set());
  const [last, setLast] = useState<Ball | null>(null);
  const [history, setHistory] = useState<number[]>([]);
  const [fair, setFair] = useState<FairRef | null>(null);
  const nextId = useRef(0);
  const [dropping, setDropping] = useState(false);

  const max = Math.min(INFO.maxBet!, g.balance);
  const inFlight = balls.length > 0;

  const land = (b: Ball) => {
    setLast(b);
    setHistory((h) => [b.multiplier, ...h].slice(0, 20));
    setFlash((f) => new Set(f).add(b.slot));
    setTimeout(
      () =>
        setFlash((f) => {
          const n = new Set(f);
          n.delete(b.slot);
          return n;
        }),
      350,
    );
    if (b.multiplier >= 1_000) sfx.bigWin();
    else if (b.payout > b.amount) sfx.win();
    else sfx.lose();
  };

  // Une seule horloge fait avancer toutes les billes en vol.
  const ballsRef = useRef<Ball[]>([]);
  ballsRef.current = balls;
  const landRef = useRef(land);
  landRef.current = land;
  useEffect(() => {
    if (!inFlight || reduced) return;
    const t = setInterval(() => {
      const next: Ball[] = [];
      const landed: Ball[] = [];
      for (const b of ballsRef.current) {
        const step = b.step + 1;
        if (step > b.path.length + 1) landed.push(b);
        else next.push({ ...b, step });
      }
      if (next.some((b) => b.step <= b.path.length)) sfx.tick();
      ballsRef.current = next;
      setBalls(next);
      landed.forEach((b) => landRef.current(b));
    }, STEP_MS);
    return () => clearInterval(t);
  }, [inFlight, reduced]);

  // Une requête à la fois (le solde affiché suit l'ordre des parties) ; plusieurs billes peuvent tomber ensemble.
  const drop = async () => {
    if (dropping || balls.length >= MAX_BALLS) return;
    setDropping(true);
    sfx.click();
    const res = await g.play({ amount, rows, risk });
    setDropping(false);
    if (!res) return;
    if (res.fair) setFair(res.fair);
    const b: Ball = {
      id: nextId.current++,
      path: res.outcome.path,
      step: 0,
      slot: res.outcome.slot,
      multiplier: res.outcome.multiplier,
      payout: res.payout,
      amount,
    };
    if (reduced) land(b);
    else {
      ballsRef.current = [...ballsRef.current, b];
      setBalls(ballsRef.current);
    }
  };

  const tutorialSteps = [
    {
      text: 'Bienvenue au plinko ! La bille tombe de clou en clou, à gauche ou à droite au hasard, et finit dans une case : ta mise est multipliée par le nombre de la case.',
    },
    {
      text: 'Règle le nombre de rangées (8 à 16) et le risque : plus il y en a, plus les bords paient… et plus ils sont rares.',
      done: rows !== 12 || risk !== 'medium' || history.length > 0,
    },
    { text: 'Choisis ta mise, puis « Lâcher la bille ».', done: history.length > 0 },
    {
      text: 'Tu peux lâcher plusieurs billes d’affilée. Le retour de chaque table est affiché dans les règles. Entraîne-toi gratuitement en cochant « Entraînement ».',
    },
  ];

  const settingsLocked = inFlight || dropping;

  return (
    <GameFrame
      gameId="plinko"
      balance={g.balance}
      training={g.training}
      trainingLeft={g.trainingLeft}
      onTraining={g.setTraining}
      onTutorial={() => setTuto(true)}
      lastFair={fair}
      rules={<PlinkoRules />}
    >
      <Tutorial steps={tutorialSteps} open={tuto} onClose={() => setTuto(false)} />

      <div className="grid gap-4 lg:grid-cols-[1fr_18rem]">
        <div className="card flex flex-col gap-2 overflow-hidden bg-ink p-2 sm:p-4">
          <Board rows={rows} risk={risk} balls={balls} flash={flash} />
          <p
            aria-live="polite"
            data-testid="plinko-result"
            className="min-h-7 text-center font-display text-lg font-bold text-white"
          >
            {last &&
              `Case ×${mult(last.multiplier)} : ${last.payout > 0 ? `${formatChips(last.payout)} jetons` : 'perdu'}`}
          </p>
        </div>

        <div className="flex flex-col gap-3">
          <div>
            <label htmlFor="plinko-rows" className="font-display font-bold">
              Rangées : {rows}
            </label>
            <input
              id="plinko-rows"
              type="range"
              min={PLINKO_MIN_ROWS}
              max={PLINKO_MAX_ROWS}
              value={rows}
              disabled={settingsLocked}
              onChange={(e) => setRows(Number(e.target.value))}
              className="h-8 w-full accent-ink"
            />
          </div>
          <div>
            <span id="plinko-risk" className="font-display font-bold">
              Risque
            </span>
            <div role="group" aria-labelledby="plinko-risk" className="mt-1 flex gap-1.5">
              {PLINKO_RISKS.map((r) => (
                <button
                  key={r}
                  type="button"
                  aria-pressed={risk === r}
                  disabled={settingsLocked}
                  onClick={() => {
                    sfx.click();
                    setRisk(r);
                  }}
                  className={`btn flex-1 !px-2 ${risk === r ? 'btn-ink' : ''}`}
                >
                  {PLINKO_RISK_NAMES[r]}
                </button>
              ))}
            </div>
          </div>
          <p className="text-sm">
            Bords : <strong>×{mult(PLINKO_TABLES[risk][rows]![0]!)}</strong> · retour de cette table
            : <strong>{pct(plinkoRtp(rows, risk))}</strong>
          </p>
          <BetAmount value={amount} onChange={setAmount} max={max} />
          <button
            type="button"
            className="btn btn-ink !min-h-14 text-lg"
            disabled={
              amount > max || dropping || balls.length >= MAX_BALLS || !!g.me?.responsible?.block
            }
            onClick={() => void drop()}
          >
            Lâcher la bille · {formatChips(amount)}
          </button>
          {settingsLocked && (
            <p className="text-xs">Rangées et risque modifiables quand les billes sont tombées.</p>
          )}
        </div>
      </div>

      {history.length > 0 && (
        <div>
          <h2 className="mb-1 text-sm font-bold">Dernières billes</h2>
          <ol className="flex flex-wrap gap-1" aria-label="Dernières billes">
            {history.map((m, i) => (
              <li
                key={i}
                className="rounded-full border-2 border-ink px-2 text-xs font-bold"
                style={{ background: slotColor(m) }}
              >
                ×{mult(m)}
              </li>
            ))}
          </ol>
        </div>
      )}
    </GameFrame>
  );
}

function PlinkoRules() {
  return (
    <>
      <p>
        La bille descend 8 à 16 rangées de clous. À chaque clou, elle part à gauche ou à droite avec
        la même chance ; elle tombe dans la case qui correspond à son nombre de rebonds à droite.
        Les cases du centre sont les plus probables, celles des bords les plus rares (1 chance sur 2
        <sup>rangées</sup> pour chaque bord). Ta mise est multipliée par le nombre de la case, et le
        gain est arrondi au jeton inférieur.
      </p>
      <p>
        Les multiplicateurs sont arrondis pour rester lisibles : le retour exact de chaque table
        (avant arrondi du gain) est entre 98,98 % et 99 %.
      </p>
      <div className="overflow-x-auto">
        <table className="text-sm">
          <caption className="text-left font-bold">Retour exact de chaque table</caption>
          <thead>
            <tr>
              <th scope="col" className="pr-3 text-left">
                Rangées
              </th>
              {PLINKO_RISKS.map((r) => (
                <th key={r} scope="col" className="pr-3 text-right">
                  {PLINKO_RISK_NAMES[r]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from(
              { length: PLINKO_MAX_ROWS - PLINKO_MIN_ROWS + 1 },
              (_, i) => i + PLINKO_MIN_ROWS,
            ).map((n) => (
              <tr key={n}>
                <th scope="row" className="pr-3 text-left font-medium">
                  {n}
                </th>
                {PLINKO_RISKS.map((r) => (
                  <td key={r} className="pr-3 text-right">
                    {pct(plinkoRtp(n, r))}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        Le chemin de la bille est fixé avant ta mise par{' '}
        <a className="font-bold underline" href="/verifier?jeu=plinko">
          un calcul vérifiable
        </a>
        .
      </p>
    </>
  );
}
