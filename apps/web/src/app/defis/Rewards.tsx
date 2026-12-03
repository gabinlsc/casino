'use client';

import type { RewardsView } from '@casino/shared';
import { Check, Gift } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useCasino } from '@/components/CasinoProvider';
import { claimReward, fetchRewards } from '@/lib/api';
import { formatChips } from '@/lib/format';
import { sfx } from '@/lib/sound';
import { toast, toastError } from '@/lib/toast';

const num = (n: number) => n.toLocaleString('fr-FR', { maximumFractionDigits: 2 });
const fmtProgress = (p: number, target: number, mult: boolean) =>
  mult ? `×${num(p)} / ×${num(target)}` : `${num(Math.min(p, target))} / ${num(target)}`;

function Item({
  title,
  description,
  emoji,
  progress,
  target,
  reward,
  claimed,
  mult,
  busy,
  onClaim,
}: {
  title: string;
  description?: string;
  emoji?: string;
  progress: number;
  target: number;
  reward: number;
  claimed: boolean;
  mult: boolean;
  busy: boolean;
  onClaim: () => void;
}) {
  const done = progress >= target;
  const pct = Math.round((Math.min(progress, target) / target) * 100);
  return (
    <li className={`card-sm flex flex-col gap-2 p-3 ${claimed ? 'bg-mint' : 'bg-white'}`}>
      <div className="flex items-start gap-2">
        {emoji && (
          <span className="text-2xl leading-none" aria-hidden>
            {emoji}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="font-bold">{title}</p>
          {description && <p className="text-sm">{description}</p>}
        </div>
        <span className="shrink-0 rounded-full border-2 border-ink bg-banana px-2 text-sm font-bold">
          +{formatChips(reward)}
        </span>
      </div>
      <div
        className="h-3 overflow-hidden rounded-full border-2 border-ink bg-white"
        role="progressbar"
        aria-label={`Progression : ${title}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        aria-valuetext={fmtProgress(progress, target, mult)}
      >
        <div className="h-full bg-ink" style={{ width: `${pct}%` }} />
      </div>
      <div className="flex items-center gap-2">
        <span className="flex-1 text-sm font-medium">{fmtProgress(progress, target, mult)}</span>
        {claimed ? (
          <span className="flex items-center gap-1 text-sm font-bold">
            <Check className="h-4 w-4" strokeWidth={3} aria-hidden /> Récompense touchée
          </span>
        ) : (
          done && (
            <button
              type="button"
              className="btn btn-ink !min-h-9 !py-1"
              disabled={busy}
              onClick={onClaim}
            >
              <Gift className="h-4 w-4" strokeWidth={3} aria-hidden />
              Récupérer
            </button>
          )
        )}
      </div>
    </li>
  );
}

export function Rewards() {
  const { me, setWallet } = useCasino();
  const [view, setView] = useState<RewardsView | null>(null);
  const [busy, setBusy] = useState(false);
  const userId = me?.user?.id;

  useEffect(() => {
    if (!userId) return;
    fetchRewards().then(setView, toastError);
  }, [userId]);

  if (me && !me.user)
    return (
      <p className="card-sm p-3 font-medium">
        Entre au casino (en invité ou avec ton profil glsc.fr) pour relever les défis.{' '}
        <Link className="font-bold underline" href="/">
          Accueil
        </Link>
      </p>
    );
  if (!view) return <p>Chargement…</p>;

  const claim = async (kind: 'challenges' | 'achievements', id: string) => {
    setBusy(true);
    try {
      const r = await claimReward(kind, id);
      setView(r.rewards);
      setWallet(r.wallet);
      sfx.coins();
      toast(`+${formatChips(r.reward)} jetons`, 'ok');
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <section className="flex flex-col gap-3" aria-labelledby="d-day">
        <h2 id="d-day" className="text-2xl">
          Défis du jour
        </h2>
        <p className="font-medium">
          Trois défis, les mêmes pour tout le monde, renouvelés chaque jour à minuit (heure de
          Paris). Seules les vraies parties comptent, pas l’entraînement.
        </p>
        <ul className="grid gap-3 sm:grid-cols-3" data-testid="challenges">
          {view.challenges.map((c) => (
            <Item
              key={c.id}
              title={c.label}
              progress={c.progress}
              target={c.target}
              reward={c.reward}
              claimed={c.claimed}
              mult={c.mult}
              busy={busy}
              onClaim={() => void claim('challenges', c.id)}
            />
          ))}
        </ul>
      </section>
      <section className="flex flex-col gap-3" aria-labelledby="d-ach">
        <h2 id="d-ach" className="text-2xl">
          Succès
        </h2>
        <p className="font-medium">
          {view.achievements.filter((a) => a.claimed).length} sur {view.achievements.length}{' '}
          débloqués. Ils restent acquis d’une saison à l’autre.
        </p>
        <ul className="grid gap-3 sm:grid-cols-2" data-testid="achievements">
          {view.achievements.map((a) => (
            <Item
              key={a.id}
              title={a.name}
              description={a.description}
              emoji={a.emoji}
              progress={a.progress}
              target={a.target}
              reward={a.reward}
              claimed={a.claimed}
              mult={a.mult}
              busy={busy}
              onClaim={() => void claim('achievements', a.id)}
            />
          ))}
        </ul>
      </section>
    </>
  );
}
