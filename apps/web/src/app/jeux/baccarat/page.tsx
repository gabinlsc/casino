import type { Metadata } from 'next';
import { BaccaratGame } from '@/components/games/BaccaratGame';

export const metadata: Metadata = { title: 'Baccarat · Casino' };

export default function BaccaratPage() {
  return <BaccaratGame />;
}
