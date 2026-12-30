import type { ReactNode } from 'react';
import { HomeLink } from './HomeLink';
import { Croupier } from './Room';

/** Page d'erreur : une table vide sous la lampe, et le croupier qui attend. */
export function Lost({
  title,
  text,
  bare = false,
  children,
}: {
  title: string;
  text: string;
  /** Hors du cadre du site (plus d'en-tête) : la page porte elle-même le retour à la salle. */
  bare?: boolean;
  children: ReactNode;
}) {
  return (
    <main className="mx-auto w-full max-w-5xl px-4 pb-16 pt-3">
      {bare && <HomeLink named />}
      <Croupier className="mx-auto mt-6 block h-auto w-44 sm:w-60" />
      <div className="felt px-5 py-12 text-center sm:px-10 sm:py-20">
        <h1 className="text-[clamp(2rem,6vw,3.75rem)] !leading-[1.02] tracking-[-0.04em]">
          {title}
        </h1>
        <p className="mx-auto mt-4 max-w-[44ch] text-lg">{text}</p>
        <div className="mt-7 flex flex-wrap justify-center gap-3">{children}</div>
      </div>
    </main>
  );
}
