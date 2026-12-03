import type { Metadata } from 'next';
import { PokerCashGame } from '@/components/games/poker/PokerGames';

export const metadata: Metadata = { title: 'Poker — tables · CASINO' };

export default function PokerCashPage() {
  return <PokerCashGame />;
}
