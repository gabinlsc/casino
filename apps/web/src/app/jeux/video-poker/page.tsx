import type { Metadata } from 'next';
import { VideoPokerGame } from '@/components/games/VideoPokerGame';

export const metadata: Metadata = { title: 'Vidéo poker · CASINO' };

export default function VideoPokerPage() {
  return <VideoPokerGame />;
}
