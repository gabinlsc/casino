import type { Metadata } from 'next';
import { LiveRouletteGame } from '@/components/games/LiveRouletteGame';

export const metadata: Metadata = { title: 'Roulette en direct · CASINO' };

export default function LiveRoulettePage() {
  return <LiveRouletteGame />;
}
