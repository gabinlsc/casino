import type { Metadata } from 'next';
import { MinesGame } from '@/components/games/MinesGame';

export const metadata: Metadata = { title: 'Mines · Casino' };

export default function MinesPage() {
  return <MinesGame />;
}
