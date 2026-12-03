import type { Metadata } from 'next';
import { PokerSngGame } from '@/components/games/poker/PokerGames';

export const metadata: Metadata = { title: 'Poker — Sit & Go · CASINO' };

export default function PokerSngPage() {
  return <PokerSngGame />;
}
