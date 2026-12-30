import type { Metadata } from 'next';
import Link from 'next/link';
import { Lost } from '@/components/Lost';

export const metadata: Metadata = { title: 'Page introuvable · Casino' };

export default function NotFound() {
  return (
    <Lost title="Pas de table ici" text="Cette page n’existe pas, ou alors elle a déménagé.">
      <Link href="/" className="btn btn-main">
        Voir les jeux
      </Link>
    </Lost>
  );
}
