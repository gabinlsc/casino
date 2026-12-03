'use client';

import { DAILY_LIMITS, JOUEURS_INFO_SERVICE, type PauseKind } from '@casino/shared';
import { useState } from 'react';
import { pause, setLimit } from '@/lib/api';
import { formatDateTime, formatDuration } from '@/lib/format';
import { closePanel } from '@/lib/panels';
import { toast, toastError } from '@/lib/toast';
import { useCasino } from './CasinoProvider';

const PAUSE_LABEL: Record<PauseKind, string> = { '24h': '24 heures', '7d': '7 jours' };

export function ResponsiblePanel() {
  const { me, setMe } = useCasino();
  const [confirm, setConfirm] = useState<PauseKind | null>(null);
  const [busy, setBusy] = useState(false);
  const r = me?.responsible;
  if (!r) return null;

  const run = async (fn: () => ReturnType<typeof pause>, ok: string) => {
    setBusy(true);
    try {
      setMe(await fn());
      toast(ok, 'ok');
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <p className="card-sm bg-banana p-3 text-sm font-medium">
        Les jetons n’ont aucune valeur, mais ton temps, si. Ces outils s’appliquent pour de vrai :
        c’est le serveur qui les fait respecter.
      </p>

      <section className="flex flex-col gap-2" aria-labelledby="r-time">
        <h3 id="r-time" className="text-lg">
          Temps de jeu aujourd’hui
        </h3>
        <p className="font-display text-2xl font-bold">{formatDuration(r.playedTodaySeconds)}</p>
        <p className="text-sm">Un rappel s’affiche à chaque heure de jeu.</p>
      </section>

      <section className="flex flex-col gap-2" aria-labelledby="r-limit">
        <h3 id="r-limit" className="text-lg">
          Limite quotidienne
        </h3>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Temps de jeu maximum par jour
          <select
            className="field"
            disabled={busy}
            value={r.limitMinutes ?? ''}
            onChange={(e) => {
              const v = e.target.value ? Number(e.target.value) : null;
              void run(() => setLimit(v), 'Limite enregistrée.');
            }}
          >
            <option value="">Aucune limite</option>
            {DAILY_LIMITS.map((m) => (
              <option key={m} value={m}>
                {formatDuration(m * 60)}
              </option>
            ))}
          </select>
        </label>
        <p className="text-xs text-ink/70">
          Une limite plus stricte s’applique tout de suite ; l’assouplir ne prend effet qu’après 24
          heures.
        </p>
        {r.pendingLimit && (
          <p className="text-sm font-medium">
            Changement prévu le {formatDateTime(r.pendingLimit.at)} :{' '}
            {r.pendingLimit.minutes === null
              ? 'aucune limite'
              : formatDuration(r.pendingLimit.minutes * 60)}
            .
          </p>
        )}
      </section>

      <section className="flex flex-col gap-2" aria-labelledby="r-pause">
        <h3 id="r-pause" className="text-lg">
          Faire une pause
        </h3>
        {r.pauseUntil ? (
          <p className="font-medium">Pause en cours jusqu’au {formatDateTime(r.pauseUntil)}.</p>
        ) : confirm ? (
          <div className="card-sm flex flex-col gap-2 bg-peach p-3">
            <p className="text-sm font-medium">
              Pendant {PAUSE_LABEL[confirm]}, impossible de jouer ou de récupérer un bonus.{' '}
              <strong>La pause ne peut pas être annulée.</strong>
            </p>
            <div className="flex gap-2">
              <button
                className="btn btn-ink flex-1"
                disabled={busy}
                onClick={() =>
                  void run(() => pause(confirm), `Pause de ${PAUSE_LABEL[confirm]} commencée.`)
                }
              >
                Confirmer
              </button>
              <button className="btn flex-1" onClick={() => setConfirm(null)}>
                Annuler
              </button>
            </div>
          </div>
        ) : (
          <div className="flex gap-2">
            {(Object.keys(PAUSE_LABEL) as PauseKind[]).map((k) => (
              <button key={k} className="btn flex-1" onClick={() => setConfirm(k)}>
                {PAUSE_LABEL[k]}
              </button>
            ))}
          </div>
        )}
      </section>

      <p className="text-sm">
        Besoin d’en parler ? <strong>{JOUEURS_INFO_SERVICE.name}</strong> :{' '}
        <a
          className="font-bold underline"
          href={`tel:${JOUEURS_INFO_SERVICE.phone.replace(/ /g, '')}`}
        >
          {JOUEURS_INFO_SERVICE.phone}
        </a>{' '}
        (appel non surtaxé) ou{' '}
        <a
          className="font-bold underline"
          href={JOUEURS_INFO_SERVICE.url}
          target="_blank"
          rel="noopener noreferrer"
        >
          joueurs-info-service.fr
        </a>
        .{' '}
        <a className="font-bold underline" href="/jeu-responsable" onClick={() => closePanel()}>
          En savoir plus
        </a>
      </p>
    </>
  );
}
