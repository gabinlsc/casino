import type { Metadata } from 'next';
import { PokerSngGame } from '@/components/games/poker/PokerGames';

export const metadata: Metadata = { title: 'Poker — Sit & Go · Casino' };

export default function PokerSngPage() {
  return <PokerSngGame />;
}
