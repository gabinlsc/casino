import type { Metadata } from 'next';
import { Rewards } from './Rewards';

export const metadata: Metadata = {
  title: 'Défis et succès · Casino',
  description: 'Trois défis par jour et des succès permanents, récompensés en jetons virtuels.',
};

export default function DefisPage() {
  return (
    <main className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 pb-10 pt-6">
      <h1 className="text-4xl sm:text-5xl">Défis et succès</h1>
      <Rewards />
    </main>
  );
}
