'use client';

import { TRAINING_BALANCE, type PlayResponse } from '@casino/shared';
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
