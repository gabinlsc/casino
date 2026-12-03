'use client';

import {
  newDeck,
  pkAct,
  pkBotAction,
  pkDeal,
  pkHandName,
  pkLegal,
  pkNextButton,
  pkPot,
  type Card,
  type PkAction,
  type PkHand,
  type PokerView,
} from '@casino/shared';
import { Bot } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { request } from '@/lib/api';
import { formatChips } from '@/lib/format';
import { useReducedMotion } from '@/lib/reduced-motion';
import { sfx } from '@/lib/sound';
import { toastError } from '@/lib/toast';
import { PokerActions, PokerFelt } from './PokerFelt';

const ME = 0;
const BOTS: Record<number, string> = { 1: 'Robot Alpha', 3: 'Robot Bêta', 4: 'Robot Gamma' };

/** Paquet mélangé au hasard du navigateur (entraînement : rien n'est en jeu, aucune graine à vérifier). */
function shuffled(): Card[] {
  const deck = newDeck();
  const r = new Uint32Array(deck.length);
  crypto.getRandomValues(r);
  for (let i = deck.length - 1; i > 0; i--) {
    const j = r[i]! % (i + 1);
    [deck[i], deck[j]] = [deck[j]!, deck[i]!];
  }
  return deck;
}

/** Vue d'une main locale, au format des tables en direct. */
function toView(
  playerName: string,
  h: PkHand | null,
  stacks: (number | null)[],
  button: number,
  blinds: PokerView['blinds'],
): PokerView {
  const done = !h || h.street === 'done';
  const legal = h && !done ? pkLegal(h) : null;
  return {
    table: 'entrainement',
    game: 'poker-cash',
    name: 'Entraînement',
    phase: h ? (done ? 'pause' : 'playing') : 'waiting',
    hand: 0,
    serverHash: '',
    endsAt: 0,
    serverNow: 0,
    blinds: h?.blinds ?? blinds,
    button: button >= 0 ? button : null,
    seats: stacks.map((st, i) => {
      if (st === null) return null;
      const p = h?.seats[i] ?? null;
      const shown = !!h && done && h.showdown && !!p && !p.folded;
      return {
        name: i === ME ? playerName : BOTS[i]!,
        stack: p && !done ? p.stack : (p?.stack ?? st),
        bet: p && !done ? p.bet : 0,
        inHand: !!p,
        folded: !!p?.folded,
        allIn: !!p?.allIn,
        sittingOut: false,
        disconnected: false,
        bank: 0,
        cards: shown ? [...p.hole] : null,
        won: h && done && p ? h.won[i]! : null,
        handName: shown ? pkHandName(h, i) : null,
      };
    }),
    board: h ? [...h.board] : [],
    pot: h && !done ? pkPot(h) : 0,
    toAct: h && !done ? h.toAct : null,
    usingBank: false,
    steps: h?.steps ?? 0,
    legal: legal ? { check: legal.check, call: legal.call, raise: legal.raise } : null,
    previous: null,
    buyIn: null,
    tournament: null,
  };
}

/**
 * Entraînement : toi contre 3 robots, une main par partie gratuite (décomptée par le serveur). Les tapis restent
 * d'une main à l'autre ; tout se joue dans le navigateur.
 */
export function PokerPractice({
  game,
  blinds,
  stack,
  trainingLeft,
  onTrainingLeft,
  playerName,
  onStack,
}: {
  game: 'poker-cash' | 'poker-sng';
  blinds: { small: number; big: number };
  stack: number;
  trainingLeft: number | null;
  onTrainingLeft: (n: number) => void;
  playerName: string;
  /** Mon tapis d'entraînement (affiché comme solde). */
  onStack: (n: number) => void;
}) {
  const reduced = useReducedMotion();
  const [stacks, setStacks] = useState<(number | null)[]>([stack, stack, null, stack, stack, null]);
  const [hand, setHand] = useState<PkHand | null>(null);
  const [button, setButton] = useState(-1);
  const [busy, setBusy] = useState(false);
  const [, force] = useState(0);
  const handRef = useRef<PkHand | null>(null);
  handRef.current = hand;

  const view = toView(playerName, hand, stacks, button, blinds);
  const done = !hand || hand.street === 'done';
  const myStack = view.seats[ME]?.stack ?? 0;
  useEffect(() => onStack(myStack), [myStack, onStack]);

  const finish = useCallback((h: PkHand) => {
    setStacks((st) => st.map((x, i) => (x === null ? null : (h.seats[i]?.stack ?? x))));
    const won = h.won[ME] ?? 0;
    if (won > 0) sfx.win();
  }, []);

  // Les robots jouent quand c'est leur tour (un court délai, sauf mouvements réduits).
  useEffect(() => {
    const h = hand;
    if (!h || h.street === 'done' || h.toAct === ME || h.toAct === null) return;
    const t = setTimeout(
      () => {
        if (handRef.current !== h) return;
        pkAct(h, h.toAct!, pkBotAction(h, h.toAct!));
        if (h.street === 'done') finish(h);
        force((n) => n + 1);
      },
      reduced ? 50 : 700,
    );
    return () => clearTimeout(t);
  });

  const deal = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await request<{ trainingLeft: number }>('POST', '/poker/practice', { game });
      onTrainingLeft(res.trainingLeft);
      // Robot sans jetons : il revient avec un tapis neuf.
      const st = stacks.map((x, i) => (x === null ? null : i !== ME && x === 0 ? stack : x));
      if (st[ME] === 0) st[ME] = stack;
      const b = pkNextButton(
        st.map((x) => !!x && x > 0),
        button,
      );
      setStacks(st);
      setButton(b);
      const h = pkDeal(
        st.map((x, i) =>
          x ? { id: `p${i}`, name: i === ME ? playerName : BOTS[i]!, stack: x } : null,
        ),
        b,
        blinds,
        shuffled(),
      );
      setHand(h);
      if (h.street === 'done') finish(h);
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  };

  const act = (a: PkAction) => {
    const h = hand!;
    try {
      pkAct(h, ME, a);
    } catch (e) {
      toastError(e);
      return;
    }
    if (a.type !== 'fold' && a.type !== 'check') sfx.chip();
    if (h.street === 'done') finish(h);
    force((n) => n + 1);
  };

  const myResult = hand && done ? hand.won[ME]! - (hand.seats[ME]?.total ?? 0) : null;
  return (
    <div className="flex flex-col gap-3" data-testid="practice">
      <p className="card-sm flex items-center gap-2 bg-lilac p-3 font-medium">
        <Bot className="h-5 w-5 shrink-0" strokeWidth={3} aria-hidden />
        Entraînement contre 3 robots : une main par partie gratuite, jetons fictifs.
      </p>
      <PokerFelt
        view={view}
        mySeat={ME}
        myCards={hand?.seats[ME]?.hole ?? null}
        reduced={reduced}
      />
      <div aria-live="polite" className="min-h-8 text-center font-display text-lg font-bold">
        {hand && done && myResult !== null
          ? myResult > 0
            ? `Tu gagnes ${formatChips(myResult)} !`
            : myResult < 0
              ? `Perdu ${formatChips(-myResult)}.`
              : 'Main nulle pour toi.'
          : hand && hand.toAct !== ME
            ? `${BOTS[hand.toAct ?? 1] ?? 'Un robot'} réfléchit…`
            : ''}
      </div>
      {hand && !done && hand.toAct === ME ? (
        <PokerActions view={view} mySeat={ME} busy={false} onAct={act} />
      ) : (
        done && (
          <button
            type="button"
            className="btn btn-ink"
            disabled={busy || !trainingLeft}
            onClick={() => void deal()}
          >
            {trainingLeft ? (hand ? 'Main suivante' : 'Distribuer') : 'Parties gratuites épuisées'}
          </button>
        )
      )}
    </div>
  );
}
