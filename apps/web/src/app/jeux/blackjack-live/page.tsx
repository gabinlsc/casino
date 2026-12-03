import type { Metadata } from 'next';
import { LiveBlackjackGame } from '@/components/games/LiveBlackjackGame';

export const metadata: Metadata = { title: 'Blackjack en direct · CASINO' };

export default function LiveBlackjackPage() {
  return <LiveBlackjackGame />;
}
