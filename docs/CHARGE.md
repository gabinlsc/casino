# Test de charge

Outil : [`tools/load/run.mjs`](../tools/load/run.mjs). Il lance de vrais joueurs contre la pile de production
construite (`pnpm build`), par l'API HTTP et le temps réel (Socket.IO), exactement comme le site.

## Scénario : 500 joueurs simultanés

| Groupe | Joueurs | Ce qu'ils font                                                                                      |
| ------ | ------: | --------------------------------------------------------------------------------------------------- |
| Poker  |     120 | profils glsc.fr répartis en **20 Sit & Go de 6** : 20 tables jouées pour de vrai jusqu'au vainqueur |
| Crash  |     200 | mise, attente, encaissement, en boucle                                                              |
| Solo   |     180 | dés et machines à sous en boucle, chacun assis aussi à la roulette en direct                        |

Les 500 joueurs gardent chacun une connexion temps réel ouverte, comme un navigateur. Chaque joueur a sa propre
adresse IP (`X-Forwarded-For`), comme derrière nginx. Une fois le test fini, on audite tout le grand livre.

Lancer : `node tools/load/run.mjs 180`, sur la pile des e2e (service de profils factice,
`GUEST_SIGNUPS_PER_HOUR` relevé).

## ⚠️ La machine de test fausse la mesure

Tout tournait sur **une seule machine** : 4 cœurs Xeon à 2,3 GHz partagés, 15 Go de mémoire.

- Cette machine faisait tourner ensemble le serveur, Postgres, Redis, le site Next.js et le générateur de charge.
- Le réseau était local (`127.0.0.1`), sans nginx ni TLS.

Les chiffres mesurent donc le **coût serveur** d'une requête, **pas** ce que vit un joueur sur Internet (il faut
y ajouter le réseau, souvent 20 à 80 ms).

Le générateur et le serveur se disputaient les mêmes cœurs. Le résultat est sans doute un peu **pessimiste** pour
le serveur. Il n'a jamais été mesuré sur le VPS de glsc.fr, qui fait aussi tourner les autres jeux. **À refaire
après le déploiement** si on veut des chiffres de production.

## Premier passage : un goulot trouvé

Avant correction (180 s, 289 requêtes/s) :

| Opération         | p50 | p95 | p99 | max (ms) |
| ----------------- | --: | --: | --: | -------: |
| dés : partie      |  26 | 267 | 466 |      677 |
| crash : mise      |  12 | 201 | 420 |      504 |
| crash : encaisser |  19 | 332 | 647 |      857 |
| poker : décision  |   4 | 182 | 349 |      583 |

Cause : chaque partie terminée crédite ou débite **le même** compte « maison » du grand livre. Toutes les
transactions faisaient donc la queue sur un seul verrou de ligne : Postgres affichait des attentes
`Lock:transactionid` en continu.

Correction : la maison est répartie sur **16 comptes**, `house`, puis `house:1` à `house:15`. Chaque manche
s'adresse toujours au même compte, choisi d'après son identifiant.

- L'audit additionne les 16 comptes.
- La somme de tous les comptes reste constante.
- Un test vérifie la répartition (`ledger.integration.test.ts`).

## Résultat après correction

500 joueurs, 180 s, **303 requêtes/s**, 20 Sit & Go lancés et joués :

| Opération                        |      n | p50 | p95 | p99 | max (ms) |
| -------------------------------- | -----: | --: | --: | --: | -------: |
| crash : mise                     | 12 864 |   6 |  16 |  30 |      153 |
| crash : encaisser                | 12 864 |   6 |  16 |  31 |      155 |
| dés : partie                     |  9 324 |   8 |  21 |  38 |      155 |
| machine à sous : tour            |  9 218 |   8 |  22 |  39 |      160 |
| poker : décision                 |    892 |   2 |   9 |  29 |      105 |
| poker : état de la table         |  9 022 |   1 |   4 |   9 |       68 |
| Sit & Go : inscription           |    120 |   7 |  24 |  35 |       46 |
| entrée (invité)                  |    380 |   8 |  22 |  50 |       83 |
| entrée (profil glsc.fr)          |    120 |  12 |  30 |  39 |       85 |
| temps réel : connexion           |    500 |   3 |   7 |  14 |       23 |
| temps réel : rejoindre une table |    300 |   1 |   4 |  14 |       22 |

Gains : le p95 des dés passe de 267 à 21 ms, celui de l'encaissement au crash de 332 à 16 ms. Les attentes de verrou
ont disparu.

Pendant le test, en moyenne :

| Processus            | Cœurs utilisés |
| -------------------- | -------------: |
| Serveur Node         |           0,44 |
| Postgres             |           0,91 |
| Générateur de charge |           0,18 |
| Redis                |           0,02 |

Il reste donc une marge large sur cette machine.

**Erreurs : 7 sur environ 55 000 requêtes.** Ce sont toutes des `404 no_table` : des robots ont continué à
interroger une table de Sit & Go déjà terminée et retirée. C'est un défaut du robot, pas du serveur. Le vrai site
quitte la table à la fin du tournoi.

**Grand livre : audit cohérent**, sans un jeton d'écart.

## Arrêt brutal en pleine charge

Pendant la charge, on tue le serveur (`kill -9`) au bout de 50 s, puis on le relance.

- **Retour en 465 ms.** Pendant environ 3 s d'arrêt, les requêtes échouent (`ECONNREFUSED`), comme attendu.
- **Sit & Go interrompus : 48 inscriptions remboursées** au démarrage. Une table de poker en mémoire ne survit pas
  à un arrêt : la cave revient au joueur, rien n'est perdu.
- **Manches de crash en cours : gardées.** Après la relance, les 100 joueurs concernés **reprennent** leur manche,
  comme le site au chargement (`GET /api/games/crash` rend la manche ouverte).
  - Chacun a reçu une fois `409 round_in_progress` avant de reprendre : c'est le refus normal d'une deuxième mise
    pendant une manche ouverte.
  - Au premier essai, les robots ne savaient pas reprendre une manche : ils boucleraient sur ce 409 (5 817 fois).
    C'était un défaut du robot, corrigé. Le serveur faisait déjà ce qu'il fallait.
- **Plus aucune erreur après la relance** (compteur figé à 1 075, toutes pendant l'arrêt).
- **Audit du grand livre cohérent** : 2 500 000 jetons en circulation, aucun écart.

## Ce que ce test ne prouve pas

- Les **latences réelles** vues d'un navigateur, sur le VPS, derrière nginx et TLS.
- Une **charge plus longue** que quelques minutes (fuites mémoire sur des heures : non mesuré).
- Plus de 500 joueurs : le plafond réel n'a pas été cherché.
