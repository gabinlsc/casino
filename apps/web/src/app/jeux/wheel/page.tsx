import type { Metadata } from 'next';
import { WheelGame } from '@/components/games/WheelGame';

export const metadata: Metadata = { title: 'Roue · Casino' };

export default function WheelPage() {
  return <WheelGame />;
}
