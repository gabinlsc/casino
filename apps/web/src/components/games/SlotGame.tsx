'use client';

import {
  LINES,
  LINE_COUNT,
  ROWS,
  SLOT_MACHINES,
  gameById,
  slotStake,
  type FairRef,
  type SlotBet,
  type SlotOutcome,
  type SlotSpin,
} from '@casino/shared';
import { useEffect, useRef, useState } from 'react';
import { GameFrame } from '@/components/game/GameFrame';
import { Tutorial, useTutorial } from '@/components/game/Tutorial';
import { formatChips } from '@/lib/format';
import { useGame } from '@/lib/game';
import { useReducedMotion } from '@/lib/reduced-motion';
import { sfx } from '@/lib/sound';
import { SymbolIcon } from './slot-symbols';

const LINE_BETS = [1, 2, 5, 10, 25, 50] as const;
const REEL_MS = 260;
const FIRST_STOP_MS = 650;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Une machine à sous : 5 rouleaux, 3 rangées, 20 lignes. */
export function SlotGame({ gameId }: { gameId: string }) {
  const m = SLOT_MACHINES[gameId]!;
  const info = gameById(gameId)!;
  const g = useGame<SlotBet, SlotOutcome>(gameId);
  const reduced = useReducedMotion();
  const [tuto, setTuto] = useTutorial(gameId);
  const [lineBet, setLineBet] = useState(1);
  const [grid, setGrid] = useState<string[][]>(() =>
    m.reels.map((strip, i) =>
      Array.from({ length: ROWS }, (_, r) => strip[(i * 3 + r) % strip.length]!),
    ),
  );
  const [spinning, setSpinning] = useState(false);
  const [spin, setSpin] = useState<SlotSpin | null>(null);
  const [freeInfo, setFreeInfo] = useState<{ index: number; total: number } | null>(null);
  const [result, setResult] = useState<{ payout: number; stake: number; free: number } | null>(
    null,
  );
  const [focusLine, setFocusLine] = useState<number | null>(null);
  const [spins, setSpins] = useState(0);
  const [fair, setFair] = useState<FairRef | null>(null);
  const alive = useRef(true);
  useEffect(
    () => () => {
      alive.current = false;
    },
    [],
  );

  const stake = slotStake({ lineBet });
  const scatter = m.symbols.find((s) => s.scatter)!;
  const wild = m.symbols.find((s) => s.wild)!;
  const symbolName = (id: string) => m.symbols.find((s) => s.id === id)?.name ?? id;

  /** Anime les rouleaux jusqu'à la grille finale : ils s'arrêtent l'un après l'autre. */
  const animate = async (final: string[][], fast: boolean) => {
    if (reduced) {
      setGrid(final);
      return;
    }
    let stopped = 0;
    const tick = setInterval(() => {
      setGrid((cur) =>
        cur.map((col, i) => {
          if (i < stopped) return final[i]!;
          const strip = m.reels[i]!;
          const p = Math.floor(Math.random() * strip.length);
          return Array.from({ length: ROWS }, (_, r) => strip[(p + r) % strip.length]!);
        }),
      );
    }, 70);
    await sleep(fast ? 250 : FIRST_STOP_MS);
    for (let i = 0; i < final.length; i++) {
      stopped = i + 1;
      setGrid((cur) => cur.map((col, k) => (k <= i ? final[k]! : col)));
      sfx.tick();
      await sleep(fast ? 120 : REEL_MS);
    }
    clearInterval(tick);
    setGrid(final);
  };

  const launch = async () => {
    if (spinning) return;
    setSpinning(true);
    setResult(null);
    setSpin(null);
    setFocusLine(null);
    setFreeInfo(null);
    const res = await g.play({ lineBet });
    if (!res) {
      setSpinning(false);
      return;
    }
    const all = res.outcome.spins;
    for (let i = 0; i < all.length && alive.current; i++) {
      const s = all[i]!;
      if (i > 0) {
        setFreeInfo({ index: i, total: res.outcome.freeSpins });
        if (!reduced) await sleep(500);
      }
      setSpin(null);
      await animate(s.grid, i > 0);
      setSpin(s);
      if (s.win > 0) sfx.coins();
      if (i === 0 && res.outcome.freeSpins > 0) {
        sfx.bigWin();
        setFreeInfo({ index: 0, total: res.outcome.freeSpins });
        if (!reduced) await sleep(1_400);
      } else if (i > 0 && !reduced) await sleep(s.win > 0 ? 700 : 350);
    }
    if (!alive.current) return;
    setResult({ payout: res.payout, stake: res.stake, free: res.outcome.freeSpins });
    if (res.fair) setFair(res.fair);
    setSpins((n) => n + 1);
    if (res.payout >= res.stake * 10) sfx.bigWin();
    else if (res.payout > 0) sfx.win();
    else sfx.lose();
    setSpinning(false);
  };

  // Cases des lignes gagnantes (ou de la ligne survolée).
  const lit = new Set<string>();
  if (spin) {
    const wins =
      focusLine === null ? spin.lineWins : spin.lineWins.filter((w) => w.line === focusLine);
    for (const w of wins)
      for (let reel = 0; reel < w.count; reel++) lit.add(`${reel}:${LINES[w.line]![reel]}`);
    if (focusLine === null && spin.scatterWin > 0)
      grid.forEach((col, reel) =>
        col.forEach((id, row) => id === scatter.id && lit.add(`${reel}:${row}`)),
      );
  }

  const tutorialSteps = [
    {
      text: `Bienvenue sur ${info.name} ! 5 rouleaux, 3 rangées et 20 lignes. Une ligne gagne quand au moins 3 symboles identiques se suivent depuis le rouleau de gauche.`,
    },
    {
      text: 'Choisis ta mise par ligne : tu joues toujours les 20 lignes, la mise totale est donc 20 fois plus grande.',
      done: lineBet !== 1 || spins > 0,
    },
    { text: 'Lance les rouleaux !', done: spins > 0 },
    {
      text: `Les cases gagnantes s’allument ; touche une ligne de la liste pour la voir seule. ${wild.name.replace(/ \(.*\)/, '')} est le joker : il remplace tous les symboles sauf ${scatter.name.replace(/ \(.*\)/, '')}, le bonus, qui paie n’importe où sur l’écran.`,
    },
    {
      text: 'La table des gains, plus bas, donne ce que rapporte chaque symbole pour ta mise. Tu peux t’entraîner gratuitement en cochant « Entraînement ».',
    },
  ];

  const canSpin =
    !spinning &&
    !g.busy &&
    stake <= g.balance &&
    stake <= info.maxBet! &&
    !g.me?.responsible?.block;

  return (
    <GameFrame
      gameId={gameId}
      balance={g.balance}
      training={g.training}
      trainingLeft={g.trainingLeft}
      onTraining={g.setTraining}
      onTutorial={() => setTuto(true)}
      lastFair={fair}
      rules={<SlotRules gameId={gameId} />}
    >
      <Tutorial steps={tutorialSteps} open={tuto} onClose={() => setTuto(false)} />
      <div className="grid gap-4 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:gap-6">
        <div className="flex flex-col gap-3">
          <div
            className={`rounded-[22px] p-3 pb-6 sm:rounded-[34px] sm:p-6 sm:pb-10 ${MACHINE_BG[gameId] ?? 'bg-plum'}`}
          >
            {freeInfo && (
              <p className="card-sm mb-2 bg-brass p-2 text-center font-bold">
                {freeInfo.index === 0
                  ? `${freeInfo.total} tours gratuits, gains ×${m.freeSpins?.multiplier ?? 1} !`
                  : `Tour gratuit ${freeInfo.index} sur ${freeInfo.total} · gains ×${m.freeSpins?.multiplier ?? 1}`}
              </p>
            )}
            <div
              role="group"
              aria-label="Rouleaux"
              aria-busy={spinning}
              className="grid grid-cols-5 gap-1 rounded-lg bg-brass p-1.5 sm:gap-1.5 sm:p-3"
              data-testid="reels"
            >
              {grid.map((col, reel) => (
                <div key={reel} className="flex flex-col gap-1 sm:gap-1.5">
                  {col.map((id, row) => {
                    const on = lit.has(`${reel}:${row}`);
                    return (
                      <div
                        key={row}
                        role="img"
                        aria-label={symbolName(id)}
                        className={`grid aspect-square place-items-center rounded transition-transform ${
                          on ? 'z-10 scale-110 bg-white ring-4 ring-ink' : 'bg-paper'
                        } ${spin && lit.size > 0 && !on ? 'opacity-60' : ''}`}
                      >
                        <SymbolIcon id={id} className="h-3/4 w-3/4" />
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>

          <div aria-live="polite" className="min-h-14">
            {result && (
              <p
                className={`card-sm p-3 text-center text-lg font-bold ${
                  result.payout > 0 ? 'bg-gain' : ''
                }`}
              >
                {result.payout > 0
                  ? `Gagné ${formatChips(result.payout)} (${result.payout >= result.stake ? '+' : '−'}${formatChips(Math.abs(result.payout - result.stake))})`
                  : 'Pas de gain cette fois'}
                {result.free > 0 && ` · dont ${result.free} tours gratuits`}
              </p>
            )}
          </div>

          {spin && (spin.lineWins.length > 0 || spin.scatterWin > 0) && (
            <div>
              <h2 className="mb-1 text-sm font-bold">
                {freeInfo && freeInfo.index > 0 ? 'Gains de ce tour gratuit' : 'Gains de ce tour'}
              </h2>
              <ul className="flex flex-wrap gap-1.5">
                {spin.lineWins.map((w) => (
                  <li key={w.line}>
                    <button
                      type="button"
                      className={`flex min-h-11 items-center gap-1.5 rounded-[5px] px-3 font-bold ${
                        focusLine === w.line ? 'bg-brass' : 'bg-paper'
                      }`}
                      aria-pressed={focusLine === w.line}
                      onClick={() => setFocusLine(focusLine === w.line ? null : w.line)}
                    >
                      Ligne {w.line + 1} : {w.count} ×
                      <SymbolIcon id={w.symbol} className="h-6 w-6" />
                      <span className="sr-only">{symbolName(w.symbol)}</span>→{' '}
                      {formatChips(w.amount)}
                    </button>
                  </li>
                ))}
                {spin.scatterWin > 0 && (
                  <li className="flex min-h-11 items-center gap-1.5 rounded-[5px] bg-paper px-3 font-bold">
                    {spin.scatters} ×<SymbolIcon id={scatter.id} className="h-6 w-6" />
                    <span className="sr-only">{symbolName(scatter.id)}</span>→{' '}
                    {formatChips(spin.scatterWin)}
                  </li>
                )}
              </ul>
            </div>
          )}
        </div>

        <div className="flex flex-col gap-3">
          <fieldset className="card-sm bg-paper p-3">
            <legend className="sr-only">Mise par ligne</legend>
            <p className="mb-2 font-bold">Mise par ligne</p>
            <div className="flex flex-wrap gap-2">
              {LINE_BETS.filter((v) => v * LINE_COUNT <= info.maxBet!).map((v) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={lineBet === v}
                  disabled={spinning}
                  onClick={() => {
                    sfx.chip();
                    setLineBet(v);
                  }}
                  className={`btn !px-3 ${lineBet === v ? 'btn-on' : ''}`}
                >
                  {v}
                </button>
              ))}
            </div>
            <p className="mt-2 text-sm">
              20 lignes × {formatChips(lineBet)} = mise totale <strong>{formatChips(stake)}</strong>
            </p>
          </fieldset>
          <button
            type="button"
            className="btn btn-main w-full !min-h-14 text-lg"
            disabled={!canSpin}
            onClick={() => void launch()}
          >
            {spinning ? 'Les rouleaux tournent…' : `Lancer · ${formatChips(stake)}`}
          </button>
          {stake > g.balance && !spinning && (
            <p className="text-sm font-medium">Solde insuffisant pour cette mise.</p>
          )}
          <PayTable gameId={gameId} lineBet={lineBet} />
        </div>
      </div>
    </GameFrame>
  );
}

const MACHINE_BG: Record<string, string> = {
  'slots-fruits': 'bg-[#C23B28]',
  'slots-ocean': 'bg-[#1F6C8C]',
  'slots-space': 'bg-[#5A3F94]',
};

/** Table des gains pour la mise par ligne choisie. */
function PayTable({ gameId, lineBet }: { gameId: string; lineBet: number }) {
  const m = SLOT_MACHINES[gameId]!;
  const scatter = m.symbols.find((s) => s.scatter)!;
  return (
    <details className="card-sm px-4 pb-4 pt-1" open>
      <summary className="cursor-pointer py-2.5 font-bold">Table des gains</summary>
      <table className="mt-2 w-full text-sm">
        <caption className="sr-only">Gains pour une mise de {lineBet} par ligne</caption>
        <thead>
          <tr className="text-left">
            <th scope="col">Symbole</th>
            <th scope="col" className="text-right">
              ×3
            </th>
            <th scope="col" className="text-right">
              ×4
            </th>
            <th scope="col" className="text-right">
              ×5
            </th>
          </tr>
        </thead>
        <tbody>
          {[...m.symbols].reverse().map((s) => {
            const pays = s.scatter ? m.scatterPays.map((p) => p * LINE_COUNT) : s.pays;
            return (
              <tr key={s.id} className="border-t-2 border-ink/10">
                <th scope="row" className="py-1 text-left font-medium">
                  <span className="flex items-center gap-2">
                    <span className={`shrink-0`}>
                      <SymbolIcon id={s.id} className="h-7 w-7" />
                    </span>
                    {s.name}
                  </span>
                </th>
                {pays.map((p, i) => (
                  <td key={i} className="text-right font-bold">
                    {formatChips(p * lineBet)}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="mt-2 text-sm">
        {scatter.name.replace(/ \(.*\)/, '')} : gain pour 3, 4 ou 5 n’importe où (sur la mise
        totale).
        {m.wildMultiplier && ' Chaque joker d’une ligne gagnante double son gain.'}
        {m.freeSpins &&
          ` 3 ou plus : ${m.freeSpins.count} tours gratuits, gains ×${m.freeSpins.multiplier}.`}
      </p>
    </details>
  );
}

function SlotRules({ gameId }: { gameId: string }) {
  const m = SLOT_MACHINES[gameId]!;
  const wild = m.symbols.find((s) => s.wild)!;
  const scatter = m.symbols.find((s) => s.scatter)!;
  return (
    <>
      <p>
        5 rouleaux, 3 rangées, 20 lignes toujours jouées. Tu choisis la mise par ligne (de 1 à 50) ;
        la mise totale vaut 20 fois la mise par ligne.
      </p>
      <ul>
        <li>
          Une ligne paie quand 3, 4 ou 5 symboles identiques se suivent à partir du rouleau de
          gauche. Seul le meilleur gain de chaque ligne compte ; les gains des lignes
          s’additionnent.
        </li>
        <li>
          {wild.name} remplace tous les symboles sauf le bonus ; un alignement de jokers seuls paie
          selon la table.
          {m.wildMultiplier &&
            ` Chaque joker présent dans une ligne gagnante multiplie son gain par ${m.wildMultiplier}.`}
        </li>
        <li>
          {scatter.name} paie n’importe où sur l’écran, à partir de 3, en multiple de la mise
          totale.
          {m.freeSpins &&
            ` 3 bonus ou plus offrent aussi ${m.freeSpins.count} tours gratuits joués avec la même mise, gains ×${m.freeSpins.multiplier} (les tours gratuits ne se redéclenchent pas).`}
        </li>
        <li>Pas de lancement automatique : chaque tour est lancé à la main.</li>
      </ul>
      <p>
        La position d’arrêt de chaque rouleau est tirée par{' '}
        <a className="font-bold underline" href={`/verifier?jeu=${gameId}`}>
          un calcul vérifiable
        </a>{' '}
        à partir de ta graine. Le retour au joueur est calculé exactement, combinaison par
        combinaison, à partir des bandes des rouleaux.
      </p>
      <h3 className="pt-2 text-lg font-bold">Les 20 lignes</h3>
      <ol className="grid grid-cols-4 gap-2 sm:grid-cols-5 [&_li]:!ml-0 [&_li]:!list-none">
        {LINES.map((rows, i) => (
          <li key={i} className="flex flex-col items-center gap-1 text-sm font-bold">
            <span
              className="grid grid-cols-5 gap-px rounded bg-ink"
              role="img"
              aria-label={`Ligne ${i + 1} : rangées ${rows.map((r) => ['haut', 'milieu', 'bas'][r]).join(', ')}`}
            >
              {[0, 1, 2].flatMap((r) =>
                rows.map((row, c) => (
                  <span
                    key={`${r}-${c}`}
                    className={`h-2.5 w-2.5 ${row === r ? 'bg-brick' : 'bg-white'}`}
                  />
                )),
              )}
            </span>
            {i + 1}
          </li>
        ))}
      </ol>
    </>
  );
}
