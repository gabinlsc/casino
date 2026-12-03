import { DAILY_LIMITS, JOUEURS_INFO_SERVICE } from '@casino/shared';
import type { Metadata } from 'next';
import { LegalPage } from '@/components/LegalPage';

export const metadata: Metadata = { title: 'Jeu responsable · CASINO' };

export default function JeuResponsable() {
  return (
    <LegalPage title="Jeu responsable" updated="3 décembre 2026">
      <p>
        Ici, les jetons n’ont aucune valeur et rien ne se gagne. Mais les mécaniques d’un casino (le
        hasard, les séries, l’envie de « se refaire ») restent les mêmes, et le temps passé à jouer,
        lui, est bien réel. Le casino applique donc les mêmes garde-fous qu’un vrai.
      </p>

      <h2>Les outils, dans le menu « Jeu responsable »</h2>
      <ul>
        <li>
          <strong>Limite de temps quotidienne</strong> :{' '}
          {DAILY_LIMITS.map((m) => (m < 60 ? `${m} min` : `${m / 60} h`)).join(', ')}. Une limite
          plus stricte s’applique immédiatement ; l’assouplir ne prend effet qu’après 24 heures.
        </li>
        <li>
          <strong>Pause de 24 heures ou de 7 jours</strong> : plus aucune partie ni aucun bonus
          jusqu’à la fin. Elle ne peut pas être annulée.
        </li>
        <li>
          <strong>Rappel à chaque heure de jeu</strong>, avec le temps passé aujourd’hui.
        </li>
        <li>
          <strong>Suppression du compte</strong> à tout moment, dans « Mon compte ».
        </li>
      </ul>
      <p>
        Le temps de jeu compte l’intervalle entre tes actions (au plus 2 minutes entre deux actions)
        ; il repart de zéro chaque jour à minuit, heure de Paris.
      </p>

      <h2>Quelques signaux</h2>
      <ul>
        <li>Jouer plus longtemps que prévu, souvent.</li>
        <li>Vouloir rattraper une série de pertes.</li>
        <li>Penser au jeu quand on fait autre chose, s’énerver quand on ne peut pas jouer.</li>
        <li>Jouer pour oublier un souci ou un moment difficile.</li>
      </ul>

      <h2>En parler</h2>
      <p>
        <strong>{JOUEURS_INFO_SERVICE.name}</strong> : écoute, information et orientation, gratuites
        et anonymes, 7 jours sur 7 de 8 h à 2 h, au{' '}
        <a href={`tel:${JOUEURS_INFO_SERVICE.phone.replace(/ /g, '')}`}>
          {JOUEURS_INFO_SERVICE.phone}
        </a>{' '}
        (appel non surtaxé) ou sur{' '}
        <a href={JOUEURS_INFO_SERVICE.url} target="_blank" rel="noopener noreferrer">
          joueurs-info-service.fr
        </a>
        . Aussi pour l’entourage d’un joueur.
      </p>
      <p>
        Si tu joues aussi à des jeux d’argent réels, l’Autorité nationale des jeux permet de
        demander une <strong>interdiction volontaire de jeux</strong> sur{' '}
        <a href="https://anj.fr" target="_blank" rel="noopener noreferrer">
          anj.fr
        </a>
        .
      </p>
    </LegalPage>
  );
}
