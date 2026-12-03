import type { Metadata } from 'next';
import { BlackjackGame } from '@/components/games/BlackjackGame';

export const metadata: Metadata = { title: 'Blackjack · CASINO' };

export default function BlackjackPage() {
  return <BlackjackGame />;
}
