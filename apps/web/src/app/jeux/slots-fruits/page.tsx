import type { Metadata } from 'next';
import { gameById } from '@casino/shared';
import { SlotGame } from '@/components/games/SlotGame';

export const metadata: Metadata = { title: `${gameById('slots-fruits')!.name} · CASINO` };

export default function FruitsPopPage() {
  return <SlotGame gameId="slots-fruits" />;
}
