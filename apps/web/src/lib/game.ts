'use client';

import { TRAINING_BALANCE, type PlayResponse, type StepResponse } from '@casino/shared';
import { useCallback, useEffect, useState } from 'react';
import { ApiError, request } from './api';
import { useCasino } from '@/components/CasinoProvider';
import { toastError } from './toast';

const post = <T>(path: string, body: unknown) => request<T>('POST', path, body);

const newRequestId = (): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');

/**
 * Partie d'un jeu contre la maison : mode réel ou entraînement (solde fictif), identifiant de requête unique (une
 * coupure réseau se rejoue sans double mise), solde du portefeuille mis à jour.
 */
export function useGame<B, O>(gameId: string) {
  const { me, setWallet } = useCasino();
  const [training, setTraining] = useState(false);
  const [trainingLeft, setTrainingLeft] = useState<number | null>(null);
  const [fakeBalance, setFakeBalance] = useState(TRAINING_BALANCE);
  const [busy, setBusy] = useState(false);
  const userId = me?.user?.id;

  useEffect(() => {
    if (!userId) return;
    request<{ trainingLeft: number }>('GET', `/games/${gameId}`)
      .then((g) => setTrainingLeft(g.trainingLeft))
      .catch(() => undefined);
  }, [gameId, userId]);

  const balance = training ? fakeBalance : (me?.wallet?.balance ?? 0);

  const play = useCallback(
    async (bet: B): Promise<PlayResponse<O> | null> => {
      setBusy(true);
      const body = { requestId: newRequestId(), bet, ...(training ? { training: true } : {}) };
      try {
        let res: PlayResponse<O>;
        try {
          res = await post<PlayResponse<O>>(`/games/${gameId}/play`, body);
        } catch (e) {
          // Réponse perdue : on rejoue la MÊME requête, le serveur renvoie le résultat sans nouvelle mise.
          if (e instanceof ApiError && e.status === 0) {
            res = await post<PlayResponse<O>>(`/games/${gameId}/play`, body);
          } else throw e;
        }
        if (training) {
          setTrainingLeft(res.trainingLeft ?? 0);
          setFakeBalance((b) => b - res.stake + res.payout);
          if (!res.trainingLeft) setTraining(false);
        } else if (me?.wallet) {
          setWallet({ ...me.wallet, balance: res.balance });
        }
        return res;
      } catch (e) {
        toastError(e);
        return null;
      } finally {
        setBusy(false);
      }
    },
    [gameId, training, me?.wallet, setWallet],
  );

  return {
    me,
    play,
    busy,
    balance,
    training,
    trainingLeft,
    setTraining: (t: boolean) => {
      if (t) setFakeBalance(TRAINING_BALANCE);
      setTraining(t);
    },
  };
}

/**
 * Manche en plusieurs décisions (blackjack, vidéo poker, mines…) : ouverture, décisions numérotées (une décision
 * renvoyée deux fois n'est jouée qu'une fois), reprise de la manche en cours au chargement, entraînement.
 */
export function useStepGame<B, V>(gameId: string) {
  const { me, setWallet } = useCasino();
  const [training, setTraining] = useState(false);
  const [trainingLeft, setTrainingLeft] = useState<number | null>(null);
  const [fakeBalance, setFakeBalance] = useState(TRAINING_BALANCE);
  const [round, setRound] = useState<StepResponse<V> | null>(null);
  const [busy, setBusy] = useState(false);
  const userId = me?.user?.id;

  useEffect(() => {
    if (!userId) return;
    request<{ trainingLeft: number; current: StepResponse<V> | null }>('GET', `/games/${gameId}`)
      .then((g) => {
        setTrainingLeft(g.trainingLeft);
        if (g.current) {
          setRound(g.current);
          if (g.current.roundId === null) {
            setTraining(true);
            setFakeBalance(TRAINING_BALANCE - g.current.stake);
          }
        }
      })
      .catch(() => undefined);
  }, [gameId, userId]);

  const balance = training ? fakeBalance : (me?.wallet?.balance ?? 0);

  const send = useCallback(
    async (path: string, body: object, prevStake: number): Promise<StepResponse<V> | null> => {
      setBusy(true);
      try {
        let res: StepResponse<V>;
        try {
          res = await post<StepResponse<V>>(path, body);
        } catch (e) {
          if (e instanceof ApiError && e.status === 0)
            res = await post<StepResponse<V>>(path, body);
          else throw e;
        }
        if (training) {
          if (res.trainingLeft !== undefined) setTrainingLeft(res.trainingLeft);
          setFakeBalance((b) => b - (res.stake - prevStake) + (res.done ? res.payout! : 0));
          // Dernière partie gratuite terminée : retour au solde réel.
          if (res.done && res.trainingLeft === 0) setTraining(false);
        } else if (me?.wallet) setWallet({ ...me.wallet, balance: res.balance });
        setRound(res);
        return res;
      } catch (e) {
        toastError(e);
        return null;
      } finally {
        setBusy(false);
      }
    },
    [training, me?.wallet, setWallet],
  );

  const start = useCallback(
    (bet: B) =>
      send(
        `/games/${gameId}/play`,
        { requestId: newRequestId(), bet, ...(training ? { training: true } : {}) },
        0,
      ),
    [send, gameId, training],
  );

  const act = useCallback(
    (action: unknown, step: number) =>
      round
        ? send(
            `/games/${gameId}/act`,
            { roundId: round.roundId, step, action, ...(training ? { training: true } : {}) },
            round.stake,
          )
        : Promise.resolve(null),
    [send, gameId, training, round],
  );

  return {
    me,
    round,
    /** Efface la manche terminée affichée (nouvelle donne). */
    clear: () => setRound(null),
    start,
    act,
    busy,
    balance,
    training,
    trainingLeft,
    inRound: !!round && !round.done,
    setTraining: (t: boolean) => {
      if (round && !round.done) return;
      if (t) setFakeBalance(TRAINING_BALANCE);
      setRound(null);
      setTraining(t);
    },
  };
}
