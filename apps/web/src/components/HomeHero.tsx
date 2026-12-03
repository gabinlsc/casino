'use client';

import { useState } from 'react';
import { claimDaily } from '@/lib/api';
import { formatChips } from '@/lib/format';
import { openPanel } from '@/lib/panels';
import { sfx } from '@/lib/sound';
import { toast, toastError } from '@/lib/toast';
import { useCasino } from './CasinoProvider';
import { EntryCard } from './EntryCard';

export function HomeHero() {
  const { me, setWallet } = useCasino();
  const [busy, setBusy] = useState(false);
  if (!me) return <div className="card h-48 animate-pulse bg-white" aria-busy="true" />;
  if (!me.user) return <EntryCard />;
  const w = me.wallet;
  return (
    <section className="card flex flex-col gap-3 bg-white p-5" aria-labelledby="h-t">
      <h2 id="h-t" className="text-2xl">
        Salut {me.user.name} !
      </h2>
      {w && (
        <>
          <p className="text-lg">
            Solde : <strong className="font-display text-2xl">{formatChips(w.balance)}</strong>{' '}
            jetons
          </p>
          <div className="flex flex-wrap gap-2">
            {!w.daily.claimedToday && (
              <button
                className="btn btn-mint"
                disabled={busy || !!me.responsible?.block}
                onClick={() => {
                  setBusy(true);
                  claimDaily()
                    .then((r) => {
                      setWallet(r.wallet);
                      sfx.coins();
                      toast(`Bonus du jour : +${formatChips(r.amount)} jetons`, 'ok');
                    })
                    .catch(toastError)
                    .finally(() => setBusy(false));
                }}
              >
                Bonus du jour : +{formatChips(w.daily.amount)}
              </button>
            )}
            <button className="btn" onClick={() => openPanel('wallet')}>
              Portefeuille
            </button>
          </div>
        </>
      )}
    </section>
  );
}
