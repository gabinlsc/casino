'use client';

import { DAILY_STREAK_CAP, REFILL_BELOW, REFILL_TO } from '@casino/shared';
import { useEffect, useState } from 'react';
import type { WalletHistoryItem, WalletView } from '@casino/shared';
import { claimDaily, claimRefill, fetchHistory } from '@/lib/api';
import { formatChips, formatDateTime } from '@/lib/format';
import { sfx } from '@/lib/sound';
import { toast, toastError } from '@/lib/toast';
import { useCasino } from './CasinoProvider';

const KIND_LABEL: Record<string, string> = {
  welcome: 'Jetons de bienvenue',
  daily: 'Bonus du jour',
  refill: 'Renflouement',
  bet: 'Mise',
  win: 'Gain',
  loss: 'Manche perdue',
  refund: 'Remboursement',
  challenge: 'Défi du jour',
  achievement: 'Succès',
  season: 'Nouvelle saison (solde remis à 5 000)',
  gift: 'Cadeau de la maison',
};

export function WalletPanel() {
  const { me, setWallet } = useCasino();
  const [items, setItems] = useState<WalletHistoryItem[] | null>(null);
  const [busy, setBusy] = useState(false);
  const w = me?.wallet;

  useEffect(() => {
    fetchHistory()
      .then((r) => setItems(r.items))
      .catch(() => setItems([]));
  }, [w?.balance]);

  if (!w) return null;
  const act = async (fn: () => Promise<{ amount: number; wallet: WalletView }>, what: string) => {
    setBusy(true);
    try {
      const r = await fn();
      setWallet(r.wallet);
      sfx.coins();
      toast(`${what} : +${formatChips(r.amount)} jetons`, 'ok');
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <div className="card-sm bg-banana p-3">
          <p className="text-sm font-bold">Solde</p>
          <p className="font-display text-2xl font-bold">{formatChips(w.balance)}</p>
        </div>
        <div className="card-sm p-3">
          <p className="text-sm font-bold">En jeu</p>
          <p className="font-display text-2xl font-bold">{formatChips(w.inPlay)}</p>
        </div>
      </div>

      <section className="card-sm flex flex-col gap-2 p-3" aria-labelledby="w-daily">
        <h3 id="w-daily" className="text-lg">
          Bonus du jour
        </h3>
        <p className="text-sm">
          1 000 jetons par jour, +100 par jour consécutif (jusqu’au {DAILY_STREAK_CAP}
          <sup>e</sup> jour). Série actuelle : <strong>{w.daily.streak}</strong>.
        </p>
        <button
          className="btn btn-mint"
          disabled={busy || w.daily.claimedToday}
          onClick={() => void act(claimDaily, 'Bonus du jour')}
        >
          {w.daily.claimedToday
            ? 'Déjà récupéré aujourd’hui'
            : `Récupérer ${formatChips(w.daily.amount)} jetons`}
        </button>
      </section>

      <section className="card-sm flex flex-col gap-2 p-3" aria-labelledby="w-refill">
        <h3 id="w-refill" className="text-lg">
          Renflouement
        </h3>
        <p className="text-sm">
          Sous {formatChips(REFILL_BELOW)} jetons, une fois par jour, ton solde remonte à{' '}
          {formatChips(REFILL_TO)}.
        </p>
        <button
          className="btn btn-sky"
          disabled={busy || !w.refill.available}
          onClick={() => void act(claimRefill, 'Renflouement')}
        >
          {w.refill.usedToday
            ? 'Déjà utilisé aujourd’hui'
            : w.refill.available
              ? `Remonter à ${formatChips(REFILL_TO)}`
              : `Disponible sous ${formatChips(REFILL_BELOW)} jetons`}
        </button>
      </section>

      <section aria-labelledby="w-hist" className="flex flex-col gap-2">
        <h3 id="w-hist" className="text-lg">
          Derniers mouvements
        </h3>
        {!items && <p className="text-sm">Chargement…</p>}
        {items?.length === 0 && <p className="text-sm">Aucun mouvement.</p>}
        <ul className="flex flex-col divide-y-2 divide-ink/10">
          {items?.map((i, n) => (
            <li key={n} className="flex items-center gap-2 py-1.5 text-sm">
              <span className="flex-1">
                <span className="font-bold">{KIND_LABEL[i.kind] ?? i.kind}</span>
                {i.game && <span> · {i.game}</span>}
                <br />
                <span className="text-xs text-ink/70">{formatDateTime(i.at)}</span>
              </span>
              <span className={`font-display font-bold ${i.amount > 0 ? 'text-felt-dark' : ''}`}>
                {i.amount > 0 ? '+' : '−'}
                {formatChips(Math.abs(i.amount))}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
