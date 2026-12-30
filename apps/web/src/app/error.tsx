'use client';

import { Lost } from '@/components/Lost';

/** Un écran a planté : le solde et la manche en cours, eux, sont gardés par le serveur. */
export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <Lost
      title="Le chat a fait tomber les cartes"
      text="Cet écran a planté. Tes jetons et ta manche en cours sont gardés par le serveur."
    >
      <button className="btn btn-main" onClick={reset}>
        Réessayer
      </button>
      {/* Un vrai chargement de page : repartir de zéro est le but. */}
      <a className="btn" href="/">
        Voir les jeux
      </a>
    </Lost>
  );
}
