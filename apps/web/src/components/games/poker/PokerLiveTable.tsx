'use client';

import {
  type PkAction,
  type PokerHandRecord,
  type PokerMine,
  type PokerView,
} from '@casino/shared';
import { Radio, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useCasino } from '@/components/CasinoProvider';
import { LiveChat } from '@/components/game/LiveChat';
import { ApiError, request } from '@/lib/api';
import { formatChips } from '@/lib/format';
import { useLiveTable } from '@/lib/live';
import { useReducedMotion } from '@/lib/reduced-motion';
import { sfx } from '@/lib/sound';
import { toastError } from '@/lib/toast';
import { PokerActions, PokerFelt, TurnBar } from './PokerFelt';

export const newRequestId = (): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');

/** Envoie une requête ; une coupure réseau est retentée une fois (les requêtes sont idempotentes). */
async function send<T>(path: string, body: object = {}): Promise<T> {
  try {
    return await request<T>('POST', path, body);
  } catch (e) {
    if (e instanceof ApiError && e.status === 0) return request<T>('POST', path, body);
    throw e;
  }
}

/**
 * Une table de poker en direct (table d'argent fictif ou tournoi) : l'état public arrive par le temps réel, mes
 * cartes par mon salon privé ; les décisions partent par l'API.
 */
export function PokerLiveTable({ tableId, canPlay }: { tableId: string; canPlay: boolean }) {
  const { me, setWallet, refresh } = useCasino();
  const reduced = useReducedMotion();
  const [busy, setBusy] = useState(false);
  const [buyIn, setBuyIn] = useState<number | null>(null);
  const [, setTick] = useState(0);
  const userId = me?.user?.id ?? null;
  const wallet = useRef(me?.wallet);
  wallet.current = me?.wallet;

  const live = useLiveTable<PokerView, PokerMine>(
    tableId,
    'poker:state',
    {
      'poker:hole': (p: {
        table: string;
        hand: number;
        seat: number;
        cards: PokerMine['cards'];
      }) => {
        if (p.table !== tableId) return;
        live.setMine((m) => ({
          seat: p.seat,
          hand: p.hand,
          cards: p.cards,
          sittingOut: m?.sittingOut ?? false,
        }));
      },
      'poker:left': (p: { table: string }) => {
        if (p.table !== tableId) return;
        live.setMine(null);
        void refresh();
      },
      'sng:finished': () => void refresh(),
    },
    userId,
  );
  const { view, mine, setMine } = live;

  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 250);
    return () => clearInterval(t);
  }, []);

  // Fin de main : son pour moi.
  const lastHand = useRef(0);
  useEffect(() => {
    if (view?.phase !== 'pause' || !mine || lastHand.current === view.previous?.hand) return;
    lastHand.current = view.previous?.hand ?? 0;
    const s = view.seats[mine.seat];
    if (s?.won) sfx.win();
  }, [view, mine]);

  const now = live.serverNow();
  const mySeat = mine && view?.seats[mine.seat] ? mine.seat : null;
  const me_ = mySeat !== null ? view!.seats[mySeat]! : null;
  const myTurn = mySeat !== null && view?.phase === 'playing' && view.toAct === mySeat;
  const secondsLeft = view ? Math.max(0, Math.ceil((view.endsAt - now) / 1000)) : 0;
  const cash = view?.buyIn ?? null;
  const balance = me?.wallet?.balance ?? 0;
  const amount = cash ? Math.min(cash.max, Math.max(cash.min, buyIn ?? cash.min)) : 0;
  const blocked = !!me?.responsible?.block;
  const myCards = mine && view && mine.hand === view.hand ? mine.cards : null;

  const run = async <T,>(fn: () => Promise<T>): Promise<T | null> => {
    if (busy) return null;
    setBusy(true);
    try {
      return await fn();
    } catch (e) {
      toastError(e);
      return null;
    } finally {
      setBusy(false);
    }
  };
  const setBalance = (b: number) => {
    if (wallet.current) setWallet({ ...wallet.current, balance: b });
  };

  const sit = (seat: number) =>
    run(async () => {
      const res = await send<{ mine: PokerMine; balance: number }>(`/poker/tables/${tableId}/sit`, {
        requestId: newRequestId(),
        seat,
        buyIn: amount,
      });
      sfx.chip();
      setMine(res.mine);
      setBalance(res.balance);
    });
  const act = (action: PkAction) =>
    run(async () => {
      const res = await send<{ view: PokerView }>(`/poker/tables/${tableId}/act`, {
        hand: view!.hand,
        step: view!.steps,
        action,
      });
      if (action.type !== 'fold' && action.type !== 'check') sfx.chip();
      live.receive(res.view);
    });
  const leave = () =>
    run(async () => {
      const res = await send<{ left: boolean; balance: number }>(`/poker/tables/${tableId}/leave`);
      setBalance(res.balance);
      if (res.left) setMine(null);
    });
  const pause = () =>
    run(async () => {
      const res = await send<{ view: PokerView }>(`/poker/tables/${tableId}/sit-out`, {
        sitOut: true,
      });
      live.receive(res.view);
    });
  const back = () =>
    run(async () => {
      const res = await send<{ view: PokerView }>(`/poker/tables/${tableId}/back`);
      live.receive(res.view);
    });
  const topUp = () =>
    run(async () => {
      const room = cash!.max - me_!.stack;
      const res = await send<{ mine: PokerMine; balance: number }>(
        `/poker/tables/${tableId}/top-up`,
        { requestId: newRequestId(), amount: Math.min(room, balance) },
      );
      setBalance(res.balance);
    });

  const toActName = view?.toAct != null ? view.seats[view.toAct]?.name : null;
  const status = !view
    ? 'Connexion à la table…'
    : view.phase === 'finished'
      ? 'Tournoi terminé'
      : view.phase === 'waiting'
        ? 'En attente de joueurs (2 au moins)'
        : view.phase === 'pause'
          ? 'Main terminée : la suivante arrive'
          : myTurn
            ? `À toi de jouer : ${secondsLeft} s${view.usingBank ? ' (réserve)' : ''}`
            : `${toActName ?? '…'} réfléchit : ${secondsLeft} s${view.usingBank ? ' (réserve)' : ''}`;
  const canSit = !!cash && canPlay && mySeat === null && !blocked && balance >= cash.min;
  const leaving = mySeat !== null && view?.phase === 'playing' && !!me_?.inHand;
  const tourney = view?.tournament;

  return (
    <div className="flex flex-col gap-3">
      <div
        className={`card-sm flex items-center gap-2 p-3 font-display text-lg font-bold ${
          myTurn ? 'bg-banana' : 'bg-white'
        }`}
        role="status"
        aria-live="polite"
        data-testid="live-status"
      >
        <Radio className="h-5 w-5 shrink-0" strokeWidth={3} aria-hidden />
        <span className="mr-auto">{status}</span>
        {!live.connected && view && <span className="text-sm">reconnexion…</span>}
      </div>
      <TurnBar view={view} now={now} />
      {tourney && (
        <p className="card-sm bg-white p-2 text-sm font-medium" data-testid="tournament">
          Niveau {tourney.level} · blinds {formatChips(view.blinds.small)}/
          {formatChips(view.blinds.big)} · hausse dans{' '}
          {Math.max(0, Math.ceil((tourney.nextLevelAt - now) / 60_000))} min · prix :{' '}
          {tourney.prizes.map((p, i) => `${i + 1}${i ? 'e' : 'er'} ${formatChips(p)}`).join(', ')}
        </p>
      )}

      <PokerFelt
        view={view}
        mySeat={mySeat}
        myCards={myCards}
        reduced={reduced}
        seatAction={(i) =>
          canSit ? (
            <button
              type="button"
              className="btn btn-banana !min-h-10 !px-2 text-sm text-ink"
              disabled={busy || amount > balance}
              onClick={() => void sit(i)}
              aria-label={`S’asseoir à la place ${i + 1} avec ${formatChips(amount)} jetons`}
            >
              S’asseoir
            </button>
          ) : null
        }
      />

      {myTurn && view ? (
        <PokerActions view={view} mySeat={mySeat} busy={busy} onAct={(a) => void act(a)} />
      ) : null}

      {mySeat !== null && me_ && (
        <div className="flex flex-wrap items-center gap-2">
          {me_.sittingOut ? (
            <button
              type="button"
              className="btn btn-banana"
              disabled={busy}
              onClick={() => void back()}
            >
              Je reviens
            </button>
          ) : (
            cash && (
              <button type="button" className="btn" disabled={busy} onClick={() => void pause()}>
                Pause
              </button>
            )
          )}
          {cash && (
            <>
              <button
                type="button"
                className="btn"
                disabled={busy || leaving || me_.stack >= cash.max || balance <= 0}
                onClick={() => void topUp()}
              >
                Recaver jusqu’à {formatChips(Math.min(cash.max, me_.stack + balance))}
              </button>
              <button type="button" className="btn" disabled={busy} onClick={() => void leave()}>
                {leaving ? 'Partir après cette main' : 'Se lever'}
              </button>
            </>
          )}
        </div>
      )}

      {cash && mySeat === null && canPlay && (
        <div className="card-sm flex flex-col gap-2 bg-white p-3">
          <label className="flex flex-wrap items-center gap-2 font-bold">
            Cave
            <input
              type="number"
              inputMode="numeric"
              className="w-32 rounded-lg border-2 border-ink px-2 py-1"
              min={cash.min}
              max={cash.max}
              step={view!.blinds.big}
              value={buyIn ?? cash.min}
              onChange={(e) => setBuyIn(Number(e.target.value) || cash.min)}
            />
            <span className="text-sm font-medium">
              entre {formatChips(cash.min)} et {formatChips(cash.max)} jetons
            </span>
          </label>
          <p className="text-sm font-medium">
            {balance < cash.min
              ? 'Solde insuffisant pour cette table.'
              : 'Choisis ta cave, puis touche « S’asseoir » sur une place libre. Tu récupères ton tapis en te levant.'}
          </p>
        </div>
      )}

      {tourney && tourney.results.length > 0 && (
        <section className="card-sm bg-white p-3" aria-labelledby={`res-${tableId}`}>
          <h3 id={`res-${tableId}`} className="font-display text-lg font-bold">
            Classement
          </h3>
          <ol className="text-sm" data-testid="results">
            {tourney.results.map((r) => (
              <li key={r.place} className="flex gap-2">
                <span className="w-8 font-bold">{r.place}.</span>
                <span className="mr-auto">{r.name}</span>
                <span className="font-bold">{r.prize ? `+${formatChips(r.prize)}` : '—'}</span>
              </li>
            ))}
          </ol>
        </section>
      )}

      {view && (
        <p className="flex flex-wrap items-center gap-2 text-xs">
          <ShieldCheck className="h-4 w-4" strokeWidth={3} aria-hidden />
          Main n° {view.hand}
          {view.serverHash && (
            <>
              , empreinte{' '}
              <span className="break-all font-mono">{view.serverHash.slice(0, 16)}…</span>
            </>
          )}
          {view.previous && (
            <Link
              className="font-bold underline"
              href={`/verifier?jeu=${view.game}&manche=${view.previous.hand}&serveur=${view.previous.serverSeed}`}
            >
              Vérifier la main n° {view.previous.hand}
            </Link>
          )}
        </p>
      )}
      {mySeat !== null && <HandHistory hand={view?.previous?.hand ?? 0} />}
      <LiveChat messages={live.chat} canChat={canPlay} onSend={live.sendChat} />
    </div>
  );
}

/** Mes dernières mains (relues à chaque nouvelle main terminée). */
function HandHistory({ hand }: { hand: number }) {
  const [hands, setHands] = useState<PokerHandRecord[] | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    request<{ hands: PokerHandRecord[] }>('GET', '/poker/hands')
      .then((r) => setHands(r.hands))
      .catch(() => undefined);
  }, [open, hand]);
  return (
    <details
      className="card-sm bg-white p-3"
      onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}
    >
      <summary className="cursor-pointer font-display text-lg font-bold">
        Historique de mes mains
      </summary>
      {!hands ? (
        <p className="mt-2 text-sm">Chargement…</p>
      ) : hands.length === 0 ? (
        <p className="mt-2 text-sm">Aucune main jouée pour l’instant.</p>
      ) : (
        <ol className="mt-2 flex flex-col gap-3 text-sm" data-testid="hand-history">
          {hands.map((h) => {
            const me = h.players.find((p) => p.me);
            return (
              <li key={h.hand} className="border-t-2 border-ink/20 pt-2">
                <p className="font-bold">
                  Main n° {h.hand} · {h.tableName} ·{' '}
                  {me && me.net !== 0
                    ? `${me.net > 0 ? '+' : '−'}${formatChips(Math.abs(me.net))}`
                    : '±0'}
                </p>
                <p>Tableau : {h.board.length ? h.board.map(cardName).join(' ') : 'aucun'}</p>
                <ul>
                  {h.players.map((p) => (
                    <li key={p.seat}>
                      {p.name}
                      {p.me ? ' (toi)' : ''} :{' '}
                      {p.cards ? p.cards.map(cardName).join(' ') : 'cartes cachées'}
                      {p.handName ? ` · ${p.handName}` : ''}
                      {p.won ? ` · gagne ${formatChips(p.won)}` : ''}
                    </li>
                  ))}
                </ul>
                <p className="text-xs">
                  {h.actions
                    .map(
                      (a) =>
                        `${h.players.find((p) => p.seat === a.seat)?.name ?? '?'} ${a.action}${a.amount ? ` ${formatChips(a.amount)}` : ''}`,
                    )
                    .join(' · ')}
                </p>
                <Link
                  className="text-xs font-bold underline"
                  href={`/verifier?jeu=${h.game}&manche=${h.hand}&serveur=${h.serverSeed}`}
                >
                  Vérifier la donne
                </Link>
              </li>
            );
          })}
        </ol>
      )}
    </details>
  );
}

const SUITS: Record<string, string> = { s: '♠', h: '♥', d: '♦', c: '♣' };
/** Carte en texte : « 10♥ ». */
const cardName = (c: string): string => `${c[0] === 'T' ? '10' : c[0]}${SUITS[c[1]!] ?? ''}`;
