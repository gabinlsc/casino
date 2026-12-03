import type { ReactNode } from 'react';

/** Mise en page des pages d'information : lisible, au style du casino. */
export function LegalPage({
  title,
  updated,
  children,
}: {
  title: string;
  updated: string;
  children: ReactNode;
}) {
  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-6">
      <article className="card space-y-4 bg-white p-5 leading-relaxed sm:p-8 [&_a]:font-bold [&_a]:underline [&_a]:decoration-coral [&_a]:decoration-2 [&_a]:underline-offset-2 [&_h2]:mt-6 [&_h2]:text-2xl [&_li]:ml-5 [&_li]:list-disc [&_table]:w-full [&_td]:border-t-2 [&_td]:border-ink/10 [&_td]:py-1 [&_th]:text-left">
        <h1 className="text-3xl sm:text-4xl">{title}</h1>
        <p className="text-sm font-medium text-ink/70">Dernière mise à jour : {updated}</p>
        {children}
      </article>
    </main>
  );
}
