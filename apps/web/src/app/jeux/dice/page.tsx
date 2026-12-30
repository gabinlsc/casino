import type { Metadata } from 'next';
import { DiceGame } from '@/components/games/DiceGame';

export const metadata: Metadata = { title: 'Dés · Casino' };

export default function DicePage() {
  return <DiceGame />;
}
