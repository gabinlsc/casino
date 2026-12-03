import type { Metadata } from 'next';
import { CrashGame } from '@/components/games/CrashGame';

export const metadata: Metadata = { title: 'Crash · CASINO' };

export default function CrashPage() {
  return <CrashGame />;
}
