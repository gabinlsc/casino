import type { Metadata } from 'next';
import { gameById } from '@casino/shared';
import { SlotGame } from '@/components/games/SlotGame';

export const metadata: Metadata = { title: `${gameById('slots-space')!.name} · CASINO` };

export default function CosmosPage() {
  return <SlotGame gameId="slots-space" />;
}
