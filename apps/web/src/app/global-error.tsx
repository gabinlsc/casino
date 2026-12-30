'use client';

import { Lost } from '@/components/Lost';
import './globals.css';

/** Même le cadre du site a planté : page complète, sans compte ni en-tête. */
export default function GlobalError() {
  return (
    <html lang="fr">
      <head>
        <title>Erreur · Casino</title>
      </head>
      <body>
        <Lost
          bare
          title="Le chat a fait tomber les cartes"
          text="Le casino a planté. Tes jetons et ta manche en cours sont gardés par le serveur."
        >
          <a className="btn btn-main" href="/">
            Recharger le casino
          </a>
        </Lost>
      </body>
    </html>
  );
}
