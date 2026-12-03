'use client';

import { Download, LogOut, ShieldCheck, Trash2, UserRound } from 'lucide-react';
import { useState } from 'react';
import { EXPORT_URL, deleteAccount, logout, rename } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { closePanel, openPanel } from '@/lib/panels';
import { toast, toastError } from '@/lib/toast';
import { useCasino } from './CasinoProvider';

export function AccountPanel() {
  const { me, setMe, refresh } = useCasino();
  const [name, setName] = useState(me?.user?.name ?? '');
  const [del, setDel] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const user = me?.user;
  if (!user) return null;

  const wrap = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <p className="text-sm">
        {user.kind === 'profile' ? 'Profil glsc.fr' : 'Compte invité'} · créé le{' '}
        {formatDateTime(user.createdAt)}
      </p>

      {user.kind === 'guest' ? (
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void wrap(async () => {
              setMe(await rename(name));
              toast('Pseudo modifié.', 'ok');
            });
          }}
        >
          <label className="flex flex-col gap-1 text-sm font-medium">
            Pseudo
            <input
              className="field"
              value={name}
              maxLength={16}
              onChange={(e) => setName(e.target.value)}
              autoComplete="nickname"
            />
          </label>
          <button className="btn" disabled={busy || name.trim() === user.name}>
            Changer de pseudo
          </button>
        </form>
      ) : (
        <p className="font-display text-xl font-bold">{user.name}</p>
      )}

      {me.glsc && (
        <a
          href={me.glsc.profileUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="btn w-full"
        >
          <UserRound className="h-4 w-4" strokeWidth={3} aria-hidden />
          {user.kind === 'profile' ? 'Mon profil glsc.fr' : 'Se connecter avec mon profil glsc.fr'}
        </a>
      )}

      <button className="btn w-full" onClick={() => openPanel('fair')}>
        <ShieldCheck className="h-4 w-4" strokeWidth={3} aria-hidden />
        Équité : mes graines
      </button>

      <section className="flex flex-col gap-2" aria-labelledby="a-data">
        <h3 id="a-data" className="text-lg">
          Mes données
        </h3>
        <a className="btn w-full" href={EXPORT_URL} download>
          <Download className="h-4 w-4" strokeWidth={3} aria-hidden />
          Télécharger mes données
        </a>
        {del === null ? (
          <button className="btn btn-coral w-full" onClick={() => setDel('')}>
            <Trash2 className="h-4 w-4" strokeWidth={3} aria-hidden />
            Supprimer mon compte
          </button>
        ) : (
          <form
            className="card-sm flex flex-col gap-2 bg-coral p-3"
            onSubmit={(e) => {
              e.preventDefault();
              void wrap(async () => {
                await deleteAccount(del);
                closePanel();
                toast('Compte supprimé. À bientôt !', 'ok');
                await refresh();
              });
            }}
          >
            <p className="text-sm font-medium">
              Tout est effacé : solde, historique, graines. C’est définitif. Tape ton pseudo (
              <strong>{user.name}</strong>) pour confirmer.
            </p>
            <label className="sr-only" htmlFor="a-del">
              Ton pseudo
            </label>
            <input
              id="a-del"
              className="field"
              value={del}
              onChange={(e) => setDel(e.target.value)}
              autoComplete="off"
            />
            <div className="flex gap-2">
              <button className="btn btn-ink flex-1" disabled={busy || del.trim() !== user.name}>
                Supprimer définitivement
              </button>
              <button type="button" className="btn flex-1" onClick={() => setDel(null)}>
                Annuler
              </button>
            </div>
          </form>
        )}
      </section>

      <button
        className="btn w-full"
        disabled={busy}
        onClick={() =>
          void wrap(async () => {
            await logout();
            closePanel();
            await refresh();
          })
        }
      >
        <LogOut className="h-4 w-4" strokeWidth={3} aria-hidden />
        Se déconnecter
      </button>
      {user.kind === 'guest' && (
        <p className="text-xs text-ink/70">
          Compte invité : il n’existe que dans ce navigateur. Une fois déconnecté, tu ne pourras
          plus le retrouver.
        </p>
      )}
    </>
  );
}
