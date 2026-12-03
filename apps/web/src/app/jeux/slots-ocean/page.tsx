import type { Metadata } from 'next';
import { gameById } from '@casino/shared';
import { SlotGame } from '@/components/games/SlotGame';

export const metadata: Metadata = { title: `${gameById('slots-ocean')!.name} · CASINO` };

export default function OceanPage() {
  return <SlotGame gameId="slots-ocean" />;
}
