'use client';

import { CLIENT_SEED_RE, type FairState } from '@casino/shared';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { fetchFair, rotateSeed } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { closePanel } from '@/lib/panels';
import { toast, toastError } from '@/lib/toast';

export function FairPanel() {
  const [s, setS] = useState<FairState | null>(null);
  const [client, setClient] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetchFair()
      .then((f) => {
        setS(f);
        setClient(f.clientSeed);
      })
      .catch(toastError);
  }, []);

  if (!s) return <p>Chargement…</p>;
  const valid = CLIENT_SEED_RE.test(client);

  return (
    <>
      <p className="text-sm">
        Chaque partie solo est tirée de ta graine client, de la graine secrète du casino (dont
        l’empreinte est publiée avant ta mise) et d’un numéro de partie.{' '}
        <Link className="font-bold underline" href="/verifier" onClick={() => closePanel()}>
          Comment vérifier
        </Link>
      </p>
      <dl className="card-sm flex flex-col gap-2 p-3 text-sm">
        <div>
          <dt className="font-bold">Empreinte de la graine du casino</dt>
          <dd className="break-all font-mono text-xs" data-testid="server-hash">
            {s.serverHash}
          </dd>
        </div>
        <div>
          <dt className="font-bold">Prochain numéro de partie (nonce)</dt>
          <dd className="font-mono">{s.nonce}</dd>
        </div>
      </dl>
      <form
        className="flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setBusy(true);
          rotateSeed(client === s.clientSeed ? undefined : client)
            .then((f) => {
              setS(f);
              setClient(f.clientSeed);
              toast('Nouvelle graine engagée, l’ancienne est révélée.', 'ok');
            })
            .catch(toastError)
            .finally(() => setBusy(false));
        }}
      >
        <label className="flex flex-col gap-1 text-sm font-medium">
          Ma graine client
          <input
            className="field font-mono text-sm"
            value={client}
            maxLength={32}
            onChange={(e) => setClient(e.target.value)}
            aria-invalid={!valid}
            autoComplete="off"
            spellCheck={false}
          />
        </label>
        {!valid && (
          <p className="text-xs font-bold">1 à 32 caractères parmi A-Z, a-z, 0-9, - et _.</p>
        )}
        <button className="btn btn-lilac" disabled={busy || !valid}>
          Changer de graine (révèle l’ancienne)
        </button>
      </form>
      {s.revealed.length > 0 && (
        <section aria-labelledby="f-rev" className="flex flex-col gap-2">
          <h3 id="f-rev" className="text-lg">
            Graines révélées
          </h3>
          <ul className="flex flex-col gap-2">
            {s.revealed.map((r) => (
              <li key={r.serverHash} className="card-sm p-2 text-xs">
                <p className="break-all font-mono">{r.serverSeed}</p>
                <p className="mt-1">
                  {r.nonces} partie{r.nonces > 1 ? 's' : ''} · graine client{' '}
                  <span className="font-mono">{r.clientSeed}</span> · révélée le{' '}
                  {formatDateTime(r.revealedAt)} ·{' '}
                  <Link
                    className="font-bold underline"
                    onClick={() => closePanel()}
                    href={`/verifier?serveur=${r.serverSeed}&empreinte=${r.serverHash}&client=${encodeURIComponent(r.clientSeed)}&nonce=0`}
                  >
                    Vérifier
                  </Link>
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
