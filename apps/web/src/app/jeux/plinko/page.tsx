import type { Metadata } from 'next';
import { PlinkoGame } from '@/components/games/PlinkoGame';

export const metadata: Metadata = { title: 'Plinko · CASINO' };

export default function PlinkoPage() {
  return <PlinkoGame />;
}
