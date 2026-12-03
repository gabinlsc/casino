'use client';

import { PK_ACTION_MS, PK_BANK_MS, type Card, type PkAction, type PokerView } from '@casino/shared';
import { useEffect, useState } from 'react';
import { PlayingCard } from '@/components/game/PlayingCard';
import { formatChips } from '@/lib/format';

/** Places affichées : 3 en haut (1 à 3), le tableau, 3 en bas (6 à 4) : on tourne dans le sens des aiguilles. */
const TOP = [0, 1, 2];
const BOTTOM = [5, 4, 3];

/**
 * Le tapis : 6 places autour du tableau et du pot. Sert aux tables en direct comme à l'entraînement.
 * `mySeat`/`myCards` : ma place et mes cartes (vues de moi seul).
 */
export function PokerFelt({
  view,
  mySeat,
  myCards,
  reduced,
  seatAction,
}: {
  view: PokerView | null;
  mySeat: number | null;
  myCards: Card[] | null;
  reduced: boolean;
  /** Contenu d'une place libre (bouton « S'asseoir »…). */
  seatAction?: (seat: number) => React.ReactNode;
}) {
  const seat = (i: number) => (
    <Seat
      key={i}
      index={i}
      view={view}
      mine={mySeat === i}
      myCards={mySeat === i ? myCards : null}
      reduced={reduced}
      action={seatAction?.(i)}
    />
  );
  return (
    <div className="felt flex flex-col gap-3 overflow-hidden p-2 sm:p-4" data-testid="poker-table">
      <ol className="grid grid-cols-3 gap-2" aria-label="Places du haut">
        {TOP.map(seat)}
      </ol>
      <section
        aria-label="Tableau"
        className="flex flex-col items-center gap-2 rounded-xl border-2 border-ink/40 bg-felt-dark/40 p-2"
      >
        <div className="flex min-h-[4.5rem] flex-wrap justify-center gap-1" data-testid="board">
          {view?.board.length ? (
            view.board.map((c, i) => (
              <PlayingCard key={`${i}-${c}`} card={c} size="sm" animate={!reduced} />
            ))
          ) : (
            <p className="self-center text-sm font-bold text-white">
              {view?.phase === 'playing' ? 'Avant le flop' : ' '}
            </p>
          )}
        </div>
        <p className="font-display font-bold text-white" data-testid="pot">
          {view && view.pot > 0 ? `Pot : ${formatChips(view.pot)}` : ' '}
          {view && (
            <span className="ml-2 text-sm font-medium">
              blinds {formatChips(view.blinds.small)}/{formatChips(view.blinds.big)}
            </span>
          )}
        </p>
      </section>
      <ol className="grid grid-cols-3 gap-2" aria-label="Places du bas">
        {BOTTOM.map(seat)}
      </ol>
    </div>
  );
}

function Seat({
  index,
  view,
  mine,
  myCards,
  reduced,
  action,
}: {
  index: number;
  view: PokerView | null;
  mine: boolean;
  myCards: Card[] | null;
  reduced: boolean;
  action: React.ReactNode;
}) {
  const s = view?.seats[index] ?? null;
  const turn = view?.toAct === index;
  const button = view?.button === index;
  const cards: (Card | null)[] | null = !s?.inHand
    ? null
    : s.cards
      ? s.cards
      : mine && myCards
        ? myCards
        : s.folded
          ? null
          : [null, null];
  const label = `Place ${index + 1}${s ? ` : ${s.name}${mine ? ' (toi)' : ''}, ${formatChips(s.stack)} jetons` : ', libre'}${
    button ? ', donneur' : ''
  }${turn ? ', à son tour' : ''}${s?.folded ? ', couché' : ''}${s?.allIn ? ', à tapis' : ''}${
    s?.sittingOut ? ', absent' : ''
  }`;
  return (
    <li
      aria-label={label}
      className={`relative flex min-h-36 min-w-0 flex-col items-center gap-1 rounded-xl border-2 border-ink p-1.5 sm:p-2 ${
        mine ? 'bg-felt-dark' : 'bg-felt-dark/60'
      } ${turn ? 'ring-4 ring-banana' : ''} ${s?.folded ? 'opacity-70' : ''}`}
      data-testid={`seat-${index}`}
    >
      {button && (
        <span
          className="absolute -right-1 -top-1 grid h-6 w-6 place-items-center rounded-full border-2 border-ink bg-white text-xs font-black text-ink"
          aria-hidden
        >
          D
        </span>
      )}
      {s ? (
        <>
          <p className="max-w-full truncate text-sm font-bold text-white sm:text-base">
            {s.name}
            {mine ? ' (toi)' : ''}
          </p>
          <p className="rounded-full bg-ink px-2 text-xs font-bold text-white sm:text-sm">
            {formatChips(s.stack)}
          </p>
          <div className="flex min-h-16 justify-center">
            {cards?.map((c, j) => (
              <div key={`${j}-${c ?? 'x'}`} className={j ? '-ml-5' : ''}>
                <PlayingCard card={c} size="sm" animate={!reduced} />
              </div>
            ))}
          </div>
          <p className="flex flex-wrap items-center justify-center gap-1 text-[0.7rem] font-bold sm:text-xs">
            {s.bet > 0 && (
              <span className="rounded-full border-2 border-ink bg-banana px-1.5 text-ink">
                {formatChips(s.bet)}
              </span>
            )}
            {s.folded && <span className="rounded-full bg-white px-1.5 text-ink">couché</span>}
            {s.allIn && <span className="rounded-full bg-coral px-1.5 text-ink">tapis</span>}
            {s.sittingOut && <span className="rounded-full bg-white px-1.5 text-ink">absent</span>}
            {s.disconnected && (
              <span className="rounded-full bg-white px-1.5 text-ink">déconnecté</span>
            )}
            {s.won ? (
              <span className="rounded-full border-2 border-ink bg-mint px-1.5 text-ink">
                +{formatChips(s.won)}
              </span>
            ) : null}
          </p>
          {s.handName && (
            <p className="text-center text-[0.7rem] font-bold text-white sm:text-xs">
              {s.handName}
            </p>
          )}
        </>
      ) : (
        <>
          <p className="text-xs font-bold uppercase text-white">Place {index + 1}</p>
          <div className="mt-auto">
            {action ?? <p className="text-sm font-medium text-white">Libre</p>}
          </div>
        </>
      )}
    </li>
  );
}

/** Barre du temps de décision. */
export function TurnBar({ view, now }: { view: PokerView | null; now: number }) {
  if (view?.phase !== 'playing' || view.toAct === null) return null;
  return (
    <div className="h-2 overflow-hidden rounded-full border-2 border-ink bg-white" aria-hidden>
      <div
        className={`h-full transition-[width] duration-200 ${view.usingBank ? 'bg-coral' : 'bg-ink'}`}
        style={{
          width: `${Math.max(0, Math.min(100, ((view.endsAt - now) / (view.usingBank ? PK_BANK_MS : PK_ACTION_MS)) * 100))}%`,
        }}
      />
    </div>
  );
}

/** Décisions : se coucher, parole ou suivre, miser ou relancer (montant total devant soi). */
export function PokerActions({
  view,
  mySeat,
  busy,
  onAct,
}: {
  view: PokerView;
  mySeat: number;
  busy: boolean;
  onAct: (a: PkAction) => void;
}) {
  const legal = view.legal!;
  const me = view.seats[mySeat]!;
  const maxBet = Math.max(0, ...view.seats.map((s) => s?.bet ?? 0));
  const raise = legal.raise;
  const [to, setTo] = useState(raise?.min ?? 0);
  const step = view.steps;
  useEffect(() => {
    setTo(raise?.min ?? 0);
  }, [step, raise?.min]);
  const clamp = (n: number) =>
    raise ? Math.max(raise.min, Math.min(raise.max, Math.round(n))) : 0;
  // Relance « au pot » : suivre, puis relancer du pot obtenu.
  const potTo = (frac: number) => maxBet + (view.pot + legal.call) * frac;
  const bet = maxBet === 0;
  const verb = bet ? 'Miser' : 'Relancer à';
  return (
    <div className="flex flex-col gap-2" role="group" aria-label="Tes décisions">
      <div className="grid grid-cols-3 gap-2">
        <button
          type="button"
          className="btn"
          disabled={busy || legal.check}
          onClick={() => onAct({ type: 'fold' })}
        >
          Se coucher
        </button>
        {legal.check ? (
          <button
            type="button"
            className="btn btn-ink"
            disabled={busy}
            onClick={() => onAct({ type: 'check' })}
          >
            Parole
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-ink"
            disabled={busy}
            onClick={() => onAct({ type: 'call' })}
          >
            {legal.call >= me.stack
              ? `Tapis ${formatChips(legal.call)}`
              : `Suivre ${formatChips(legal.call)}`}
          </button>
        )}
        <button
          type="button"
          className="btn btn-banana"
          disabled={busy || !raise}
          onClick={() => onAct({ type: 'raise', to: clamp(to) })}
        >
          {raise
            ? clamp(to) === raise.max
              ? `Tapis ${formatChips(raise.max)}`
              : `${verb} ${formatChips(clamp(to))}`
            : verb}
        </button>
      </div>
      {raise && raise.max > raise.min && (
        <div className="card-sm flex flex-col gap-2 bg-white p-2">
          <label className="flex items-center gap-2 text-sm font-bold">
            <span className="shrink-0">{bet ? 'Mise' : 'Relance'}</span>
            <input
              type="range"
              className="w-full accent-ink"
              min={raise.min}
              max={raise.max}
              step={view.blinds.small}
              value={clamp(to)}
              onChange={(e) => setTo(Number(e.target.value))}
              aria-valuetext={`${formatChips(clamp(to))} jetons`}
            />
          </label>
          <div className="grid grid-cols-4 gap-1">
            {(
              [
                ['Min.', raise.min],
                ['½ pot', potTo(0.5)],
                ['Pot', potTo(1)],
                ['Tapis', raise.max],
              ] as const
            ).map(([l, v]) => (
              <button
                key={l}
                type="button"
                className="btn !min-h-9 !px-1 !py-1 text-sm"
                onClick={() => setTo(clamp(v))}
              >
                {l}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
