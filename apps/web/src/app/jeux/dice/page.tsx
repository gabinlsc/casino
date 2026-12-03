import type { Metadata } from 'next';
import { DiceGame } from '@/components/games/DiceGame';

export const metadata: Metadata = { title: 'Dés · CASINO' };

export default function DicePage() {
  return <DiceGame />;
}
