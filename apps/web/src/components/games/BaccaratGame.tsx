'use client';

import {
  BAC_SPOTS,
  BAC_SPOT_INFO,
  gameById,
  type BacBet,
  type BacOutcome,
  type BacSpot,
  type BacWinner,
  type FairRef,
} from '@casino/shared';
import { useRef, useState } from 'react';
import { ChipPicker } from '@/components/game/ChipPicker';
import { GameFrame } from '@/components/game/GameFrame';
import { PlayingCard } from '@/components/game/PlayingCard';
import { Tutorial, useTutorial } from '@/components/game/Tutorial';
import { formatChips } from '@/lib/format';
import { useGame } from '@/lib/game';
import { useReducedMotion } from '@/lib/reduced-motion';
import { sfx } from '@/lib/sound';

const INFO = gameById('baccarat')!;
const CARD_MS = 450;
const WINNER: Record<BacWinner, { label: string; short: string; bg: string }> = {
  player: { label: 'Le joueur gagne', short: 'J', bg: 'bg-sky' },
  banker: { label: 'La banque gagne', short: 'B', bg: 'bg-coral' },
  tie: { label: 'Égalité', short: 'É', bg: 'bg-mint' },
};
const SPOT_BG: Record<BacSpot, string> = {
  'player-pair': 'bg-white',
  player: 'bg-sky',
  tie: 'bg-mint',
  banker: 'bg-coral',
  'banker-pair': 'bg-white',
};
// Téléphone : joueur et banque en grand sur la 1re ligne, paires et égalité dessous ; ordinateur : une ligne.
const SPOT_LAYOUT: Record<BacSpot, string> = {
  'player-pair': 'order-3 col-span-2 sm:order-none sm:col-span-1',
  player: 'order-1 col-span-3 sm:order-none sm:col-span-1',
  tie: 'order-4 col-span-2 sm:order-none sm:col-span-2',
  banker: 'order-2 col-span-3 sm:order-none sm:col-span-1',
  'banker-pair': 'order-5 col-span-2 sm:order-none sm:col-span-1',
};
const ORDER: BacSpot[] = ['player-pair', 'player', 'tie', 'banker', 'banker-pair'];

type Bets = Partial<Record<BacSpot, number>>;
const total = (b: Bets) => Object.values(b).reduce((s, v) => s + (v ?? 0), 0);

/** Ordre d'apparition des cartes : J, B, J, B, puis 3e carte du joueur, puis de la banque. */
function revealOrder(o: BacOutcome): ('p' | 'b')[] {
  const seq: ('p' | 'b')[] = ['p', 'b', 'p', 'b'];
  if (o.player.length > 2) seq.push('p');
  if (o.banker.length > 2) seq.push('b');
  return seq;
}

export function BaccaratGame() {
  const g = useGame<BacBet, BacOutcome>('baccarat');
  const reduced = useReducedMotion();
  const [tuto, setTuto] = useTutorial('baccarat');
  const [chip, setChip] = useState(20);
  const [bets, setBets] = useState<Bets>({});
  const [lastBets, setLastBets] = useState<Bets>({});
  const [outcome, setOutcome] = useState<BacOutcome | null>(null);
  const [shown, setShown] = useState(0);
  const [result, setResult] = useState<{ payout: number; stake: number } | null>(null);
  const [road, setRoad] = useState<BacWinner[]>([]);
  const [rounds, setRounds] = useState(0);
  const [fair, setFair] = useState<FairRef | null>(null);
  const [dealing, setDealing] = useState(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  const stake = total(bets);
  const max = Math.min(INFO.maxBet!, g.balance);
  const bankerOdd = (bets.banker ?? 0) % 20 !== 0;

  const add = (spot: BacSpot) => {
    if (dealing || stake + chip > max) return;
    sfx.chip();
    setBets((b) => ({ ...b, [spot]: (b[spot] ?? 0) + chip }));
  };

  const deal = async () => {
    if (!stake || dealing || bankerOdd) return;
    setDealing(true);
    setResult(null);
    setOutcome(null);
    setShown(0);
    const placed = bets;
    const res = await g.play(
      Object.fromEntries(BAC_SPOTS.map((s) => [s, placed[s] ?? 0])) as BacBet,
    );
    if (!res) {
      setDealing(false);
      return;
    }
    const o = res.outcome;
    setOutcome(o);
    const n = revealOrder(o).length;
    timers.current.forEach(clearTimeout);
    const finish = () => {
      setShown(n);
      setDealing(false);
      setResult({ payout: res.payout, stake: res.stake });
      setRoad((r) => [o.winner, ...r].slice(0, 30));
      setRounds((k) => k + 1);
      if (res.fair) setFair(res.fair);
      setLastBets(placed);
      setBets({});
      if (res.payout > res.stake * 5) sfx.bigWin();
      else if (res.payout > res.stake) sfx.win();
      else if (res.payout < res.stake) sfx.lose();
    };
    if (reduced) return finish();
    timers.current = Array.from({ length: n }, (_, i) =>
      setTimeout(() => {
        sfx.card();
        setShown(i + 1);
      }, i * CARD_MS),
    );
    timers.current.push(setTimeout(finish, n * CARD_MS + 300));
  };

  // Cartes visibles de chaque main selon l'avancement de la distribution.
  const visible = (side: 'p' | 'b'): number => {
    if (!outcome) return 0;
    return revealOrder(outcome)
      .slice(0, shown)
      .filter((x) => x === side).length;
  };
  const done = !!result && !!outcome;

  const tutorialSteps = [
    {
      text: 'Bienvenue au baccarat ! Deux mains, « Joueur » et « Banque », reçoivent 2 ou 3 cartes selon des règles fixes. La plus proche de 9 gagne.',
    },
    {
      text: 'Choisis un jeton et pose-le sur « Joueur », « Banque » ou « Égalité ». Tu ne prends aucune décision ensuite.',
      done: stake > 0 || rounds > 0,
    },
    { text: 'Distribue !', done: rounds > 0 },
    {
      text: 'Les cartes valent leur nombre, le 10 et les figures 0, et on ne garde que le chiffre des unités (7 + 8 = 5). La banque gagne un peu plus souvent : ses gains sont donc réduits de 5 %.',
    },
  ];

  const hand = (side: 'p' | 'b') => {
    const cards = outcome ? (side === 'p' ? outcome.player : outcome.banker) : [];
    const n = visible(side);
    const label = side === 'p' ? 'Joueur' : 'Banque';
    const totalShown = done ? (side === 'p' ? outcome.playerTotal : outcome.bankerTotal) : null;
    const won = done && outcome.winner === (side === 'p' ? 'player' : 'banker');
    return (
      <section
        aria-label={label}
        className={`flex flex-col items-center gap-2 rounded-xl p-2 ${won ? 'bg-felt-dark ring-4 ring-banana' : ''}`}
      >
        <p className="font-display font-bold">
          {label}
          {totalShown !== null && (
            <span className="ml-2 rounded-full bg-ink px-2 py-0.5 text-sm">{totalShown}</span>
          )}
        </p>
        <div className="flex min-h-24 sm:min-h-28">
          {cards.slice(0, n).map((c, i) => (
            <div key={`${i}-${c}`} className={i ? '-ml-8 sm:-ml-6' : ''}>
              <PlayingCard card={c} animate={!reduced} />
            </div>
          ))}
        </div>
      </section>
    );
  };

  return (
    <GameFrame
      gameId="baccarat"
      balance={g.balance}
      training={g.training}
      trainingLeft={g.trainingLeft}
      onTraining={g.setTraining}
      onTutorial={() => setTuto(true)}
      lastFair={fair}
      rules={<BaccaratRules />}
    >
      <Tutorial steps={tutorialSteps} open={tuto} onClose={() => setTuto(false)} />
      <div className="felt flex flex-col gap-3 overflow-hidden p-3 sm:p-5">
        <div className="grid grid-cols-2 gap-2">
          {hand('p')}
          {hand('b')}
        </div>
        <div
          aria-live="polite"
          data-testid="bac-result"
          className="min-h-8 text-center font-display text-lg font-bold"
        >
          {done && (
            <>
              {WINNER[outcome.winner].label}
              {outcome.playerPair && ' · paire joueur'}
              {outcome.bankerPair && ' · paire banque'} ·{' '}
              {result.payout > 0 ? `rendu ${formatChips(result.payout)}` : 'perdu'}
            </>
          )}
        </div>
        <div role="group" aria-label="Tapis" className="grid grid-cols-6 gap-1.5 sm:gap-2">
          {ORDER.map((s) => (
            <button
              key={s}
              type="button"
              disabled={dealing}
              onClick={() => add(s)}
              aria-label={`${BAC_SPOT_INFO[s].name}, ${BAC_SPOT_INFO[s].pays}${bets[s] ? `, mise ${formatChips(bets[s])}` : ''}`}
              className={`relative flex min-h-16 flex-col items-center justify-center rounded-lg border-2 border-ink px-1 text-ink ${SPOT_BG[s]} ${SPOT_LAYOUT[s]} ${done && (outcome.winner === s || (s === 'player-pair' && outcome.playerPair) || (s === 'banker-pair' && outcome.bankerPair)) ? 'ring-4 ring-banana' : ''}`}
            >
              <span className="font-display text-sm font-bold sm:text-base">
                {BAC_SPOT_INFO[s].name}
              </span>
              <span className="text-xs">{BAC_SPOT_INFO[s].pays}</span>
              {bets[s] ? (
                <span
                  className="absolute -right-1.5 -top-1.5 grid h-7 min-w-7 place-items-center rounded-full border-2 border-dashed border-ink bg-banana px-1 text-[10px] font-bold"
                  aria-hidden
                >
                  {bets[s] >= 1000 ? `${Math.round(bets[s] / 100) / 10}k` : bets[s]}
                </span>
              ) : null}
            </button>
          ))}
        </div>
      </div>

      {road.length > 0 && (
        <div>
          <h2 className="mb-1 text-sm font-bold">Derniers coups</h2>
          <ol className="flex flex-wrap gap-1" aria-label="Derniers résultats">
            {road.map((w, i) => (
              <li
                key={i}
                className={`grid h-7 w-7 place-items-center rounded-full border-2 border-ink text-xs font-bold ${WINNER[w].bg}`}
                aria-label={WINNER[w].label}
              >
                {WINNER[w].short}
              </li>
            ))}
          </ol>
        </div>
      )}

      <ChipPicker value={chip} onChange={setChip} max={INFO.maxBet!} />
      {bankerOdd && (
        <p className="text-sm font-bold" role="status">
          La mise sur la banque doit être un multiple de 20 (commission de 5 % en jetons entiers).
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="btn"
          disabled={dealing || !stake}
          onClick={() => setBets({})}
        >
          Effacer
        </button>
        <button
          type="button"
          className="btn"
          disabled={dealing || !!stake || !total(lastBets) || total(lastBets) > max}
          onClick={() => setBets(lastBets)}
        >
          Rejouer la mise
        </button>
        <button
          type="button"
          className="btn btn-ink ml-auto"
          disabled={
            dealing || g.busy || !stake || stake > max || bankerOdd || !!g.me?.responsible?.block
          }
          onClick={() => void deal()}
        >
          {dealing ? 'Distribution…' : `Distribuer · ${formatChips(stake)}`}
        </button>
      </div>
    </GameFrame>
  );
}

function BaccaratRules() {
  return (
    <>
      <p>
        Punto banco, 8 jeux mélangés à chaque coup. Deux mains, « Joueur » et « Banque », reçoivent
        chacune deux cartes ; la plus proche de 9 gagne. Les cartes valent leur nombre, l’as 1, le
        10 et les figures 0, et seul le chiffre des unités compte.
      </p>
      <ul>
        <li>8 ou 9 d’emblée (abattage) : personne ne tire.</li>
        <li>Le joueur tire une 3e carte avec 0 à 5, reste avec 6 ou 7.</li>
        <li>
          Si le joueur n’a pas tiré, la banque tire avec 0 à 5. Sinon, elle tire selon son total et
          la 3e carte du joueur : toujours avec 0 à 2 ; avec 3 sauf contre un 8 ; avec 4 contre 2 à
          7 ; avec 5 contre 4 à 7 ; avec 6 contre 6 ou 7 ; jamais avec 7.
        </li>
        <li>Joueur : 1 pour 1. Banque : 0,95 pour 1 (commission de 5 %, mise multiple de 20).</li>
        <li>Égalité : 8 pour 1 ; les mises « Joueur » et « Banque » sont alors rendues.</li>
        <li>
          Paire joueur, paire banque : 11 pour 1 si les deux premières cartes ont le même rang.
        </li>
      </ul>
      <p>
        Retours exacts (calculés sur toutes les suites de cartes possibles) : banque 98,94 %, joueur
        98,76 %, égalité 85,64 %, paires 89,64 %. Le sabot est fixé avant le coup par{' '}
        <a className="font-bold underline" href="/verifier?jeu=baccarat">
          un calcul vérifiable
        </a>
        .
      </p>
    </>
  );
}
