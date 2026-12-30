import type { Metadata } from 'next';
import { Leaderboards } from './Leaderboards';

export const metadata: Metadata = {
  title: 'Classements · Casino',
  description:
    'Fortune du mois, gain de la semaine, classement par jeu, plus gros coups, poker et palmarès des saisons.',
};

export default function ClassementsPage() {
  return (
    <main className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 pb-10 pt-6">
      <h1 className="text-4xl sm:text-5xl">Classements</h1>
      <Leaderboards />
    </main>
  );
}
