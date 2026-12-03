import type { Metadata } from 'next';
import { Leaderboards } from './Leaderboards';

export const metadata: Metadata = {
  title: 'Classements · CASINO',
  description:
    'Fortune du mois, gain de la semaine, classement par jeu, plus gros coups, poker et palmarès des saisons.',
};

export default function ClassementsPage() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-6">
      <h1 className="text-3xl sm:text-4xl">
        <span className="hl">Classements</span>
      </h1>
      <Leaderboards />
    </main>
  );
}
