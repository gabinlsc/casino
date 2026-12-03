import {
  DAILY_BASE,
  DAILY_STREAK_CAP,
  DAILY_STREAK_STEP,
  GAMES,
  REFILL_BELOW,
  REFILL_TO,
  STARTING_CHIPS,
  dailyBonus,
} from '@casino/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { LegalPage } from '@/components/LegalPage';
import { formatChips } from '@/lib/format';

export const metadata: Metadata = { title: 'Règles · CASINO' };

export default function Regles() {
  return (
    <LegalPage title="Règles du casino" updated="3 décembre 2026">
      <h2>Des jetons sans aucune valeur</h2>
      <p>
        <strong>
          Les jetons du casino sont 100 % virtuels. Ils ne s’achètent pas, ne se retirent pas, ne
          s’échangent contre rien et ne se donnent pas entre joueurs. Ils n’ont aucune valeur
          monétaire ou marchande.
        </strong>{' '}
        Il n’y a aucun gain réel à espérer : ce n’est pas un jeu d’argent. Il est gratuit, sans
        publicité ni achat.
      </p>

      <h2>Qui peut jouer</h2>
      <ul>
        <li>Les personnes de 18 ans et plus, qui le déclarent en entrant.</li>
        <li>
          En invité (compte lié à ce navigateur) ou avec un profil des jeux de glsc.fr (le même
          profil que sur les autres jeux de <a href="https://games.glsc.fr">games.glsc.fr</a>).
        </li>
        <li>
          Les tables à plusieurs (poker, tables en direct) sont réservées aux profils glsc.fr.
        </li>
        <li>Un seul compte par personne.</li>
      </ul>

      <h2>D’où viennent les jetons</h2>
      <table>
        <tbody>
          <tr>
            <td>À l’ouverture du compte</td>
            <td className="font-bold">{formatChips(STARTING_CHIPS)} jetons</td>
          </tr>
          <tr>
            <td>Bonus du jour</td>
            <td className="font-bold">
              {formatChips(DAILY_BASE)}, +{DAILY_STREAK_STEP} par jour consécutif (jusqu’à{' '}
              {formatChips(dailyBonus(DAILY_STREAK_CAP))} le {DAILY_STREAK_CAP}
              <sup>e</sup> jour)
            </td>
          </tr>
          <tr>
            <td>Renflouement (une fois par jour)</td>
            <td className="font-bold">
              sous {formatChips(REFILL_BELOW)} jetons, le solde remonte à {formatChips(REFILL_TO)}
            </td>
          </tr>
          <tr>
            <td>Défis du jour et succès</td>
            <td className="font-bold">jetons en récompense</td>
          </tr>
        </tbody>
      </table>
      <p>Les jours se comptent à l’heure de Paris. Chaque jeu fixe une mise maximale.</p>

      <h2>Saisons mensuelles</h2>
      <p>
        Le 1<sup>er</sup> de chaque mois à minuit (heure de Paris), une nouvelle saison commence :
        tous les soldes repartent à {formatChips(STARTING_CHIPS)} jetons et le classement « Fortune
        » repart de zéro. Le palmarès des saisons passées reste consultable. Les jetons engagés à ce
        moment-là (partie en cours, place à une table de poker) ne sont pas touchés.
      </p>

      <h2>Classements, défis et succès</h2>
      <p>
        Seuls les profils des jeux de glsc.fr apparaissent dans les{' '}
        <Link href="/classements">classements</Link> : un compte invité joue, mais n’est pas classé.
        Chaque onglet indique ton rang dans cet onglet.
      </p>
      <ul>
        <li>
          <b>Fortune</b> : solde et jetons en jeu, saison du mois ; les 10 premiers entrent au
          palmarès.
        </li>
        <li>
          <b>Semaine</b> : gain net (gains − mises) depuis lundi, tous jeux.
        </li>
        <li>
          <b>Par jeu</b> : gain net du mois sur un jeu.
        </li>
        <li>
          <b>Plus gros coup</b> : le plus beau gain en une partie, depuis toujours, en
          multiplicateur (gain ÷ mise) ou en jetons (gain − mise) ; hors poker.
        </li>
        <li>
          <b>Poker</b> : jetons gagnés aux tables du mois (comptés quand tu te lèves) ; Sit & Go :
          victoires, puis deuxièmes places.
        </li>
      </ul>
      <p>
        Les <Link href="/defis">défis du jour</Link> (trois par jour, les mêmes pour tous) et les
        succès (permanents) rapportent des jetons, à récupérer une fois. Seules les vraies parties
        comptent : jamais l’entraînement. Une pause volontaire suspend aussi ces récompenses.
      </p>

      <h2>Pas de transfert entre joueurs</h2>
      <p>
        Aucun jeton ne passe d’un joueur à un autre, sauf aux tables de poker, par le jeu lui-même.
        Perdre volontairement pour donner ses jetons à quelqu’un est interdit et repéré : les
        comptes concernés peuvent être exclus des classements ou supprimés.
      </p>

      <h2>Des tirages vérifiables</h2>
      <p>
        Chaque résultat est tiré d’une graine secrète du casino, engagée <em>avant</em> ta mise (son
        empreinte est publiée), de ta propre graine et du numéro de la partie. Tu peux tout
        recalculer sur la page <Link href="/verifier">Vérifier une partie</Link>.
      </p>

      <h2>Retour théorique au joueur</h2>
      <p>
        Part moyenne des mises rendue aux joueurs sur un très grand nombre de parties, calculée et
        testée pour chaque jeu. Le poker se joue entre joueurs, sans commission.
      </p>
      <table>
        <thead>
          <tr>
            <th>Jeu</th>
            <th>Retour</th>
          </tr>
        </thead>
        <tbody>
          {GAMES.filter((g) => g.rtp !== null).map((g) => (
            <tr key={g.id}>
              <td>{g.name}</td>
              <td className="font-bold">{g.rtp!.toLocaleString('fr-FR')} %</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>Les règles détaillées de chaque jeu sont présentées dans le jeu, avec un tutoriel.</p>

      <h2>Pannes</h2>
      <p>
        Si le casino s’arrête pendant une partie, elle est terminée à la reprise si son résultat
        était déjà tiré, sinon ta mise t’est rendue. Aucun jeton ne se perd.
      </p>
    </LegalPage>
  );
}
