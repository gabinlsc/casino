'use client';

import { useEffect, useId, useMemo, useState } from 'react';
import { CLIENT_SEED_RE, VERIFIERS, isSeedHex, sharedRoundInputs, verify } from '@casino/shared';

interface Form {
  game: string;
  serverSeed: string;
  expectedHash: string;
  clientSeed: string;
  nonce: string;
  roundId: string;
}

const EMPTY: Form = {
  game: VERIFIERS[0]!.id,
  serverSeed: '',
  expectedHash: '',
  clientSeed: '',
  nonce: '0',
  roundId: '',
};

/** Préremplissage par l'URL : /verifier?jeu=…&serveur=…&client=…&nonce=…&empreinte=…&manche=… */
function fromQuery(search: string): Partial<Form> {
  const q = new URLSearchParams(search);
  const out: Partial<Form> = {};
  const map: [keyof Form, string][] = [
    ['game', 'jeu'],
    ['serverSeed', 'serveur'],
    ['expectedHash', 'empreinte'],
    ['clientSeed', 'client'],
    ['nonce', 'nonce'],
    ['roundId', 'manche'],
  ];
  for (const [k, p] of map) {
    const v = q.get(p);
    if (v !== null) out[k] = v.slice(0, 200);
  }
  if (out.game && !VERIFIERS.some((v) => v.id === out.game)) delete out.game;
  return out;
}

export function Verifier() {
  const [f, setF] = useState<Form>(EMPTY);
  const id = useId();
  useEffect(() => {
    setF((prev) => ({ ...prev, ...fromQuery(window.location.search) }));
  }, []);

  const game = VERIFIERS.find((v) => v.id === f.game) ?? VERIFIERS[0]!;
  const set = (k: keyof Form) => (e: { target: { value: string } }) =>
    setF((prev) => ({ ...prev, [k]: e.target.value }));

  const result = useMemo(() => {
    const serverSeed = f.serverSeed.trim();
    if (!serverSeed) return null;
    if (!isSeedHex(serverSeed))
      return { error: 'La graine serveur fait 64 caractères hexadécimaux (0-9, a-f).' };
    let clientSeed = f.clientSeed.trim();
    let nonce = Number(f.nonce);
    if (game.shared) {
      const round = Number(f.roundId);
      if (!Number.isSafeInteger(round) || round < 1) return { error: 'Numéro de manche invalide.' };
      ({ clientSeed, nonce } = sharedRoundInputs(game.id, round));
    } else {
      if (!CLIENT_SEED_RE.test(clientSeed))
        return { error: 'Graine client : 1 à 32 caractères parmi A-Z, a-z, 0-9, - et _.' };
      if (!Number.isSafeInteger(nonce) || nonce < 0) return { error: 'Nonce invalide.' };
    }
    return {
      clientSeed,
      nonce,
      ...verify({ serverSeed, clientSeed, nonce, game: game.id, expectedHash: f.expectedHash }),
    };
  }, [f, game]);

  return (
    <section className="card flex flex-col gap-4 p-4" aria-labelledby={`${id}-t`}>
      <h2 id={`${id}-t`} className="text-xl">
        Recalculer
      </h2>
      <label className="flex flex-col gap-1 font-medium">
        Jeu
        <select className="field" value={f.game} onChange={set('game')}>
          {VERIFIERS.map((v) => (
            <option key={v.id} value={v.id}>
              {v.label}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 font-medium">
        Graine serveur révélée
        <input
          className="field font-mono text-sm"
          value={f.serverSeed}
          onChange={set('serverSeed')}
          spellCheck={false}
          autoComplete="off"
          placeholder="64 caractères hexadécimaux"
        />
      </label>
      <label className="flex flex-col gap-1 font-medium">
        Empreinte publiée avant la partie (facultatif)
        <input
          className="field font-mono text-sm"
          value={f.expectedHash}
          onChange={set('expectedHash')}
          spellCheck={false}
          autoComplete="off"
        />
      </label>
      {game.shared ? (
        <label className="flex flex-col gap-1 font-medium">
          Numéro de manche
          <input
            className="field"
            inputMode="numeric"
            value={f.roundId}
            onChange={set('roundId')}
          />
        </label>
      ) : (
        <div className="grid gap-4 sm:grid-cols-[1fr_8rem]">
          <label className="flex flex-col gap-1 font-medium">
            Graine client
            <input
              className="field font-mono text-sm"
              value={f.clientSeed}
              onChange={set('clientSeed')}
              spellCheck={false}
              autoComplete="off"
            />
          </label>
          <label className="flex flex-col gap-1 font-medium">
            Nonce
            <input className="field" inputMode="numeric" value={f.nonce} onChange={set('nonce')} />
          </label>
        </div>
      )}

      <div aria-live="polite" className="flex flex-col gap-3">
        {!result && <p>Colle une graine serveur révélée pour lancer le calcul.</p>}
        {result && 'error' in result && (
          <p role="alert" className="card-sm bg-coral p-3 font-medium">
            {result.error}
          </p>
        )}
        {result && 'hash' in result && (
          <>
            <p
              className={`card-sm p-3 font-medium ${
                result.hashMatches === false
                  ? 'bg-coral'
                  : result.hashMatches
                    ? 'bg-mint'
                    : 'bg-white'
              }`}
            >
              {result.hashMatches === null
                ? 'Empreinte de cette graine : '
                : result.hashMatches
                  ? '✓ La graine correspond à l’empreinte publiée : '
                  : '✗ La graine NE correspond PAS à l’empreinte publiée : '}
              <code className="break-all text-sm">{result.hash}</code>
            </p>
            <dl className="card-sm flex flex-col gap-2 p-3">
              <div>
                <dt className="font-display font-bold">Message signé (bloc 0)</dt>
                <dd className="break-all font-mono text-sm">
                  {result.clientSeed}:{result.nonce}:0
                </dd>
              </div>
              <div>
                <dt className="font-display font-bold">HMAC-SHA256 (bloc 0)</dt>
                <dd className="break-all font-mono text-sm">{result.firstBlock}</dd>
              </div>
              {result.lines.map((l) => (
                <div key={l.label}>
                  <dt className="font-display font-bold">{l.label}</dt>
                  <dd className="break-words font-mono text-sm">{l.value}</dd>
                </div>
              ))}
            </dl>
          </>
        )}
      </div>
    </section>
  );
}
