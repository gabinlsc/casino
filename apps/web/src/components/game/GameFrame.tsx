'use client';

import { gameById, type FairRef } from '@casino/shared';
import { BookOpen, GraduationCap, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { useCasino } from '@/components/CasinoProvider';
import { formatChips } from '@/lib/format';
import { openPanel } from '@/lib/panels';

/**
 * Cadre commun des jeux : titre, solde (réel ou d'entraînement), mode entraînement, tutoriel, règles, équité.
 * Sans compte, invite à entrer d'abord.
 */
export function GameFrame({
  gameId,
  balance,
  training,
  trainingLeft,
  onTraining,
  onTutorial,
  rules,
  lastFair,
  children,
}: {
  gameId: string;
  balance: number;
  training: boolean;
  trainingLeft: number | null;
  onTraining: (t: boolean) => void;
  onTutorial: () => void;
  rules: ReactNode;
  lastFair: FairRef | null;
  children: ReactNode;
}) {
  const { me } = useCasino();
  const info = gameById(gameId)!;

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-4 px-4 py-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-3xl sm:text-4xl">{info.name}</h1>
        <button className="btn !min-h-9 !py-1" onClick={onTutorial}>
          <GraduationCap className="h-4 w-4" strokeWidth={3} aria-hidden /> Comment jouer
        </button>
        <a className="btn !min-h-9 !py-1" href="#regles">
          <BookOpen className="h-4 w-4" strokeWidth={3} aria-hidden /> Règles
        </a>
      </div>

      {!me ? (
        <div className="card h-64 animate-pulse bg-white" aria-busy="true" />
      ) : !me.user ? (
        <p className="card bg-banana p-5 font-medium">
          Pour jouer, entre d’abord au casino (18 ans et plus) :{' '}
          <Link className="font-bold underline" href="/#entrer">
            c’est par ici
          </Link>
          .
        </p>
      ) : (
        <>
          <div
            className={`card-sm flex flex-wrap items-center gap-3 p-3 ${training ? 'bg-lilac' : 'bg-white'}`}
          >
            <p className="mr-auto font-medium">
              {training ? 'Solde d’entraînement' : 'Solde'} :{' '}
              <strong className="font-display text-xl" data-testid="game-balance">
                {formatChips(balance)}
              </strong>
              {info.maxBet !== null && (
                <span className="ml-2 text-sm">· mise max. {formatChips(info.maxBet)}</span>
              )}
            </p>
            <label className="flex items-center gap-2 text-sm font-bold">
              <input
                type="checkbox"
                className="h-5 w-5 accent-ink"
                checked={training}
                disabled={!training && !trainingLeft}
                onChange={(e) => onTraining(e.target.checked)}
              />
              Entraînement ({trainingLeft ?? '…'} partie{trainingLeft === 1 ? '' : 's'} gratuite
              {trainingLeft === 1 ? '' : 's'})
            </label>
          </div>
          {training && (
            <p className="text-sm font-medium">
              Entraînement : jetons fictifs, rien n’est compté. Les tirages ne sont pas ceux de ta
              graine.
            </p>
          )}
          {children}
          {lastFair && (
            <p className="flex flex-wrap items-center gap-2 text-xs">
              <ShieldCheck className="h-4 w-4" strokeWidth={3} aria-hidden />
              Dernière partie n° {lastFair.nonce}, graine client{' '}
              <span className="font-mono">{lastFair.clientSeed}</span>, empreinte{' '}
              <span className="break-all font-mono">{lastFair.serverHash.slice(0, 16)}…</span>
              <button className="font-bold underline" onClick={() => openPanel('fair')}>
                Vérifier
              </button>
            </p>
          )}
        </>
      )}

      <section id="regles" className="card bg-white p-5" aria-labelledby="regles-t">
        <h2 id="regles-t" className="mb-3 text-2xl">
          Règles
        </h2>
        <div className="space-y-2 [&_li]:ml-5 [&_li]:list-disc">{rules}</div>
        <p className="mt-3 text-sm">
          {info.rtp !== null && info.maxBet !== null ? (
            <>
              Retour théorique au joueur : <strong>{info.rtp.toLocaleString('fr-FR')} %</strong>.
              Mise maximale : {formatChips(info.maxBet)} jetons.{' '}
            </>
          ) : (
            <>Jeu entre joueurs : le casino ne prend aucune commission. </>
          )}
          Jetons virtuels, sans aucune valeur.
        </p>
      </section>
    </main>
  );
}
