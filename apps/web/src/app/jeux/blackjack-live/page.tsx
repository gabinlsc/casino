import type { Metadata } from 'next';
import { LiveBlackjackGame } from '@/components/games/LiveBlackjackGame';

export const metadata: Metadata = { title: 'Blackjack en direct · Casino' };

export default function LiveBlackjackPage() {
  return <LiveBlackjackGame />;
}
