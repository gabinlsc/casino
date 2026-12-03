import type { Metadata } from 'next';
import { Rewards } from './Rewards';

export const metadata: Metadata = {
  title: 'Défis et succès · CASINO',
  description: 'Trois défis par jour et des succès permanents, récompensés en jetons virtuels.',
};

export default function DefisPage() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-6">
      <h1 className="text-3xl sm:text-4xl">
        <span className="hl">Défis et succès</span>
      </h1>
      <Rewards />
    </main>
  );
}
