import type { Metadata } from 'next';
import { RouletteGame } from '@/components/games/RouletteGame';

export const metadata: Metadata = { title: 'Roulette européenne · CASINO' };

export default function RoulettePage() {
  return <RouletteGame />;
}
