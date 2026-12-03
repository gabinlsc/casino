'use client';

import { STARTING_CHIPS } from '@casino/shared';
import { UserRound } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { enterAsGuest } from '@/lib/api';
import { formatChips } from '@/lib/format';
import { sfx } from '@/lib/sound';
import { toastError } from '@/lib/toast';
import { useCasino } from './CasinoProvider';

/** Entrée au casino : déclaration de majorité obligatoire, pseudo facultatif, ou profil glsc.fr. */
export function EntryCard() {
  const { me, setMe } = useCasino();
  const [name, setName] = useState('');
  const [adult, setAdult] = useState(false);
  const [busy, setBusy] = useState(false);

  return (
    <section id="entrer" className="card flex flex-col gap-4 bg-white p-5" aria-labelledby="e-t">
      <h2 id="e-t" className="text-2xl">
        Entrer au casino
      </h2>
      <p>
        {formatChips(STARTING_CHIPS)} jetons offerts pour commencer, puis un bonus chaque jour. Les
        jetons sont virtuels : ils ne s’achètent pas, ne se retirent pas et n’ont aucune valeur.
      </p>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          setBusy(true);
          enterAsGuest(name)
            .then((m) => {
              setMe(m);
              sfx.coins();
            })
            .catch(toastError)
            .finally(() => setBusy(false));
        }}
      >
        <label className="flex flex-col gap-1 font-medium">
          Pseudo (facultatif)
          <input
            className="field"
            value={name}
            maxLength={16}
            onChange={(e) => setName(e.target.value)}
            autoComplete="nickname"
            placeholder="Sinon, un pseudo t’est attribué"
          />
        </label>
        <label className="flex items-start gap-2 font-medium">
          <input
            type="checkbox"
            className="mt-0.5 h-5 w-5 shrink-0 accent-ink"
            checked={adult}
            onChange={(e) => setAdult(e.target.checked)}
            required
          />
          <span>
            J’ai 18 ans ou plus et j’ai compris que les jetons n’ont aucune valeur (
            <Link className="underline" href="/regles">
              règles
            </Link>
            ).
          </span>
        </label>
        <button className="btn btn-ink" disabled={busy || !adult}>
          Entrer en invité
        </button>
      </form>
      {me?.glsc && (
        <div className="flex flex-col gap-2 border-t-3 border-dashed border-ink pt-4">
          <p className="text-sm">
            Tu as un profil des jeux de glsc.fr ? Connecte-toi, puis reviens ici : ton profil est
            reconnu automatiquement. Les tables à plusieurs (poker, tables en direct) lui sont
            réservées.
          </p>
          <a href={me.glsc.profileUrl} className="btn" target="_blank" rel="noopener noreferrer">
            <UserRound className="h-4 w-4" strokeWidth={3} aria-hidden />
            Se connecter avec mon profil glsc.fr
          </a>
        </div>
      )}
    </section>
  );
}
