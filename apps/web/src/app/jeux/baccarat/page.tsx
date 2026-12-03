import type { Metadata } from 'next';
import { BaccaratGame } from '@/components/games/BaccaratGame';

export const metadata: Metadata = { title: 'Baccarat · CASINO' };

export default function BaccaratPage() {
  return <BaccaratGame />;
}
