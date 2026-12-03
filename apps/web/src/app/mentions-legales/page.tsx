import type { Metadata } from 'next';
import Link from 'next/link';
import { LegalPage } from '@/components/LegalPage';

export const metadata: Metadata = { title: 'Mentions légales · CASINO' };

export default function MentionsLegales() {
  return (
    <LegalPage title="Mentions légales" updated="3 décembre 2026">
      <h2>Éditeur</h2>
      <p>
        CASINO est un jeu gratuit, sans publicité ni achat, édité à titre personnel par Gabin
        LESCOAT. Contact : <a href="mailto:pro@glsc.fr">pro@glsc.fr</a>. Directeur de la publication
        : Gabin LESCOAT.
      </p>
      <h2>Hébergement</h2>
      <p>IONOS SE, Elgendorfer Str. 57, 56410 Montabaur, Allemagne — www.ionos.fr.</p>
      <h2>Nature du service : pas un jeu d’argent</h2>
      <p>
        Les jetons du casino sont 100 % virtuels : ils ne peuvent être ni achetés, ni retirés, ni
        échangés contre de l’argent, un bien ou un service, ni transférés entre joueurs, et n’ont
        aucune valeur. Aucune somme n’est demandée pour jouer et aucun gain n’est offert. Le service
        ne constitue donc pas un jeu d’argent et de hasard au sens de l’article L. 320-1 du code de
        la sécurité intérieure. Il est réservé aux personnes majeures.
      </p>
      <h2>Crédits</h2>
      <ul>
        <li>Polices Fredoka et Space Grotesk : SIL Open Font License, servies depuis ce site.</li>
        <li>Icônes : Lucide, licence ISC.</li>
        <li>Sons : synthétisés dans le navigateur.</li>
        <li>
          Code source : <a href="https://github.com/gabinlsc/casino">github.com/gabinlsc/casino</a>.
        </li>
      </ul>
      <h2>Contenus des joueurs</h2>
      <p>
        Les pseudos et les messages du chat sont écrits par les joueurs. Un contenu injurieux ou
        illicite peut être signalé dans le jeu ou à <a href="mailto:pro@glsc.fr">pro@glsc.fr</a> :
        il sera retiré et le compte pourra être supprimé.
      </p>
      <h2>Données personnelles</h2>
      <p>
        Voir la <Link href="/confidentialite">politique de confidentialité</Link>.
      </p>
    </LegalPage>
  );
}
