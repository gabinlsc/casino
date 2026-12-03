import type { Metadata } from 'next';
import { LegalPage } from '@/components/LegalPage';

export const metadata: Metadata = { title: 'Confidentialité · CASINO' };

export default function Confidentialite() {
  return (
    <LegalPage title="Confidentialité" updated="3 décembre 2026">
      <p>
        Le casino collecte le strict nécessaire pour fonctionner. Pas de publicité, pas de mesure
        d’audience, pas de traceur tiers : tout est servi depuis ce site.
      </p>

      <h2>Responsable du traitement</h2>
      <p>
        Gabin LESCOAT — <a href="mailto:pro@glsc.fr">pro@glsc.fr</a>.
      </p>

      <h2>Ce qui est collecté, pourquoi, combien de temps</h2>
      <ul>
        <li>
          <b>Ton compte</b> : pseudo, date de la déclaration de majorité, réglages de jeu
          responsable (pause, limite) ; avec un profil glsc.fr, l’identifiant du profil. Pour faire
          fonctionner le jeu (exécution du service). Conservé jusqu’à la suppression du compte.
        </li>
        <li>
          <b>Tes jetons et tes parties</b> : mouvements de jetons, parties jouées, graines d’équité,
          bonus, défis et succès récupérés. Pour le jeu, la vérification des tirages et les
          classements. Conservés avec le compte. Le palmarès d’une saison garde le pseudo des 10
          premiers profils, jusqu’à la suppression de leur compte.
        </li>
        <li>
          <b>Ton temps de jeu</b> par jour : pour la limite et le rappel horaire. Effacé au bout de
          90 jours.
        </li>
        <li>
          <b>Tables à plusieurs</b> : une empreinte chiffrée (HMAC) de ton adresse IP — jamais
          l’adresse elle-même — pour empêcher deux comptes d’une même connexion de jouer à la même
          table (intérêt légitime : un jeu équitable). Effacée au bout de 90 jours, comme
          l’historique des mains de poker (tes cartes, tes décisions, tes gains), qui sert aussi à
          repérer les pertes volontaires au profit d’un complice. Les messages du chat sont
          conservés 30 jours, pour pouvoir traiter un signalement.
        </li>
        <li>
          <b>Journaux techniques</b> du serveur (adresse IP, page demandée, date) : pour la sécurité
          et le dépannage. Effacés automatiquement par rotation.
        </li>
        <li>
          <b>Comptes invités</b> : un compte invité sans session active depuis 30 jours n’est plus
          accessible ; il est supprimé automatiquement.
        </li>
      </ul>

      <h2>Cookies et stockage</h2>
      <p>
        Uniquement des cookies indispensables, qui ne demandent donc pas de consentement : la
        session de jeu (<code>casino_sid</code>, 30 jours) et, si tu en as un, le cookie de ton
        profil des jeux de glsc.fr (<code>glsc_sid</code>), transmis tel quel au service des profils
        de glsc.fr pour te reconnaître. Le choix du son et l’heure du dernier rappel restent dans
        ton navigateur.
      </p>

      <h2>Destinataires</h2>
      <p>
        Personne d’autre que l’éditeur. Ton pseudo est visible des autres joueurs (tables,
        classements) ; avec un profil glsc.fr, tes résultats apparaissent aussi dans les classements
        de <a href="https://games.glsc.fr">games.glsc.fr</a>, du même éditeur : pour chaque séance
        de jeu, le jeu, la date et ton gain net (et ta place à un Sit & Go). Jamais pour un compte
        invité ni pour l’entraînement. Les données sont hébergées en Allemagne (IONOS), dans l’Union
        européenne.
      </p>

      <h2>Tes droits</h2>
      <ul>
        <li>
          <b>Accès et portabilité</b> : « Mon compte » → « Télécharger mes données » (fichier JSON).
        </li>
        <li>
          <b>Rectification</b> : ton pseudo se change dans « Mon compte » (pour un profil glsc.fr,
          sur games.glsc.fr).
        </li>
        <li>
          <b>Effacement</b> : « Mon compte » → « Supprimer mon compte ». Tout ce qui te concerne est
          effacé. Le grand livre des jetons garde la trace des mouvements, sans plus aucun lien avec
          toi, pour que le total des jetons reste exact.
        </li>
        <li>
          <b>Opposition, limitation, question</b> : <a href="mailto:pro@glsc.fr">pro@glsc.fr</a>,
          réponse sous un mois. Tu peux aussi saisir la{' '}
          <a href="https://www.cnil.fr/fr/plaintes">CNIL</a>.
        </li>
      </ul>
    </LegalPage>
  );
}
