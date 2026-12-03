# Definition of Done — CASINO

Deux niveaux :

1. **Chaque changement** (PR) coche la liste A avant d'être mergé.
2. **Le produit** est évalué contre la liste B. Chaque point indique son état et la preuve qui le justifie.
   ✅ fait et vérifié · ⚠️ fait en partie ou pas encore vérifié en conditions réelles · ❌ pas fait.

Ce document reprend celui de CONQUEST et le complète pour un casino : règles exactes, taux de retour prouvés,
grand livre sans erreur, tirages vérifiables.

## A. Pour chaque PR

- [ ] Branche `feature/…` → PR → CI verte → merge (squash) → branche supprimée. Commits au nom de l'auteur, sans
      aucune trace d'outil tiers (branches, commits, PR, code, commentaires).
- [ ] La CI passe :
  - `pnpm audit --prod` : aucune vulnérabilité haute ou critique ;
  - format, lint typé, typecheck (e2e compris) ;
  - tests unitaires et d'intégration contre un vrai Postgres et un vrai Redis, seuils de couverture tenus ;
  - build, build des images Docker, validation des fichiers compose, `nginx -t` des gabarits, shellcheck ;
  - e2e Chromium sur ordinateur et téléphone : aucune violation de CSP, aucune erreur JavaScript, aucune violation
    WCAG grave ou critique (axe-core).
- [ ] **Règles** : toute règle de jeu, tout barème et tout tirage vivent dans `@casino/shared`, en fonctions pures
      testées. Le serveur fait foi, le client affiche. Le client n'envoie que des décisions (mise, carte, retrait),
      jamais un résultat.
- [ ] **Taux de retour** : chaque jeu documente son RTP et un test le vérifie (énumération exacte si possible, sinon
      simulation de plusieurs millions de tirages avec une tolérance justifiée par l'écart type).
- [ ] **Jetons** : aucun solde ne bouge sans écriture équilibrée dans le grand livre ; mise, gain et remboursement
      sont atomiques (une transaction) et idempotents (clé unique) ; un solde ne devient jamais négatif (garanti par
      la base). Redis n'est jamais la source de vérité d'un solde.
- [ ] **Équité** : tout tirage dérive d'une graine engagée (hash publié) AVANT la mise et se recalcule sur
      `/verifier`.
- [ ] Toute écriture concurrente est atomique ou verrouillée, et idempotente au rejeu (réponse perdue, panne,
      double clic, deux onglets).
- [ ] Une nouvelle donnée personnelle a une base légale, une durée de conservation, et figure dans l'export, la
      suppression et `/confidentialite`.
- [ ] Le changement visible est vérifié dans un vrai navigateur (ordinateur et téléphone), clavier compris quand le
      jeu s'y prête.
- [ ] README, règles (`/regles`) et ce document sont à jour. Ce qui n'a pas pu être vérifié est écrit comme tel.

## B. Le produit

État au 3 décembre 2026 (phase 1 en cours).

### Cadre légal et jeu responsable

| Point                                                               | État | Preuve                                                                                                                                                               |
| ------------------------------------------------------------------- | ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Jetons sans valeur, ni achat ni retrait ni transfert, écrit partout | ✅   | accueil, pied de chaque page, entrée, `/regles`, `/mentions-legales` (vérifié par `e2e/shell.spec.ts`)                                                               |
| Confirmation de majorité à l'entrée                                 | ✅   | invité : case obligatoire ; profil glsc.fr : confirmation demandée avant de jouer (`e2e/shell.spec.ts`) ; serveur : `account.integration.test.ts`                    |
| Rappel permanent « jetons virtuels, aucun gain réel »               | ✅   | bandeau en haut de chaque page                                                                                                                                       |
| Pause volontaire (24 h, 7 j), limite de session, rappel horaire     | ✅   | `responsible.test.ts`, `account.integration.test.ts` ; écran : limite, assouplissement différé, pause confirmée, bonus bloqués, rappel horaire (`e2e/shell.spec.ts`) |
| Lien Joueurs Info Service (09 74 75 13 13)                          | ✅   | bandeau, fenêtre « Jeu responsable », rappel horaire, `/jeu-responsable`                                                                                             |

### Économie de jetons

| Point                                                                         | État | Preuve                                                                                                                                                                                                          |
| ----------------------------------------------------------------------------- | ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Grand livre en partie double, montants entiers, clé d'idempotence             | ✅   | `ledger.integration.test.ts` : déclencheurs de la base (transaction déséquilibrée refusée au COMMIT, solde modifié sans écriture refusé, ajout seul), même clé rejouée 20 fois en parallèle → un seul mouvement |
| Somme de tous les comptes constante (création par bonus tracée)               | ✅   | `auditLedger` après chaque scénario, opérations aléatoires concurrentes ; audit horaire en production et `deploy.sh audit`                                                                                      |
| Solde jamais négatif (CHECK + verrou de ligne), aucun double débit concurrent | ✅   | 50 mises simultanées de 300 sur 5 000 → exactement 16 acceptées ; deux onglets, même mise → un seul débit                                                                                                       |
| Reprise après panne : manche remboursée ou terminée                           | ✅   | manche ouverte remboursée au redémarrage, ou terminée si l'issue est connue ; connexion Postgres tuée en pleine transaction → rien d'appliqué                                                                   |
| Barème : départ, bonus quotidien et série, renflouement, mises maximales      | ⚠️   | 5 000 au départ, bonus 1 000 + 100/jour (plafond 7), renflouement à 2 000 sous 100 : `economy.test.ts`, `ledger.integration.test.ts` ; mises maximales avec chaque jeu                                          |

### Équité prouvable

| Point                                                      | État | Preuve                                                                                                                                                                                                                                                    |
| ---------------------------------------------------------- | ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Graine serveur engagée avant la mise, graine client, nonce | ✅   | `fair.integration.test.ts` : empreinte seule jusqu'à la rotation (graine chiffrée au repos, AES-256-GCM), nonces uniques sous concurrence, rotation refusée pendant une partie en cours, tables partagées : empreinte publiée avant, graine révélée après |
| Conversion sans biais (rejet), distribution vérifiée       | ✅   | `fair.test.ts` : HMAC comparé à `node:crypto`, rejet testé valeur par valeur et par propriétés (fast-check), χ² (37 cases, réels, 24 permutations de Fisher-Yates, pondéré), vecteur figé                                                                 |
| Page « Vérifier une partie » dans le navigateur            | ✅   | `e2e/verifier.spec.ts` (ordinateur et téléphone, axe) : bloc HMAC et entiers identiques au calcul de `node:crypto` ; chaque jeu y ajoute son vérificateur                                                                                                 |

### Jeux

Chaque jeu : règles exactes et testées, retour théorique documenté, mise maximale, tutoriel interactif, 5 parties
d'entraînement, vérificateur, e2e ordinateur et téléphone.

| Jeu                                                                                                    | État | Preuve                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ------------------------------------------------------------------------------------------------------ | ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Fruits Pop, Océan, Cosmos (machines à sous)                                                            | ✅   | retour EXACT 96,00 / 96,01 / 95,99 % calculé combinaison par combinaison, recoupé par recherche exhaustive de toutes les positions d'arrêt sur une petite machine ; lignes, joker, multiplicateur, bonus espacés, tours gratuits (`slots.test.ts`) ; partie rejouée à l'identique après révélation, mise maximale (`games.integration.test.ts`) ; vérificateur (`verify.test.ts`) ; e2e tutoriel, tours, solde exact, 3 machines, entraînement (`e2e/slots.spec.ts`)                                                                                                                                                                                 |
| Roulette européenne                                                                                    | ✅   | retour 36/37 vérifié mise par mise sur les 157 mises du tapis (`roulette.test.ts`) ; partie, rejeu, mises refusées, entraînement (`games.integration.test.ts`) ; e2e tutoriel, mises, lancer, entraînement (`e2e/roulette.spec.ts`)                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Blackjack                                                                                              | ✅   | règles pas à pas (blackjack, assurance, banque S17, doubler, séparer jusqu'à 4 mains, as séparés), stratégie de base, retour 99,6 % : 80 millions de mains simulées, 99,62 % ± 0,03 % (`packages/shared/scripts/blackjack-rtp.ts`) et contrôle statistique dans `blackjack.test.ts` ; manches rejouées carte par carte après révélation, décision rejouée appliquée une fois, une manche à la fois, pause, reprise après 30 min, entraînement (`blackjack.integration.test.ts`) ; e2e main complète, reprise après rechargement, entraînement (`e2e/blackjack.spec.ts`)                                                                              |
| Vidéo poker (Jacks or Better 9/6)                                                                      | ✅   | nombre exact de chaque combinaison sur les 2 598 960 mains ; retour EXACT 99,5439 % avec la stratégie optimale (inclusion-exclusion sur toutes les mains et les 32 façons de garder, `video-poker-rtp.ts`), conseil recoupé avec ce calcul (`video-poker.test.ts`) ; mains rejouées après révélation, tirage rejoué appliqué une fois, main abandonnée tirée avec le meilleur choix, entraînement (`video-poker.integration.test.ts`) ; e2e conseil, garder, tirer, reprise, clavier, entraînement (`e2e/video-poker.spec.ts`)                                                                                                                       |
| Baccarat                                                                                               | ✅   | tableau de tirage case par case, gains, commission en jetons entiers (banque multiple de 20) ; probabilités EXACTES sur 8 jeux (joueur 44,6247 %, banque 45,8597 %, égalité 9,5156 %) et retours 98,94 / 98,76 / 85,64 / 89,64 %, recoupés par l’énumération complète des suites de cartes jouées avec la vraie règle (`baccarat.test.ts`) ; coups rejoués après révélation (`games.integration.test.ts`) ; vérificateur ; e2e mises, distribution, solde, entraînement (`e2e/baccarat.spec.ts`)                                                                                                                                                     |
| Crash                                                                                                  | ✅   | point de crash ⌊99/(1−u)⌋ : P(crash ≥ x) = 0,99/x exactement, donc 99 % pour toute façon d’encaisser (cible automatique et encaissement à la main suivent la même règle « gagné si crash ≥ multiplicateur ») ; courbe sur l’horloge du serveur, plafond ×1 000 (`crash.test.ts`) ; point de crash secret pendant la partie, encaissement juste avant / juste après le crash, attente de la fin côté serveur (requête longue), partie abandonnée, entraînement, point de crash recalculé après révélation (`crash.integration.test.ts`) ; vérificateur ; e2e encaissement à la main, cible automatique, reprise au rechargement (`e2e/crash.spec.ts`) |
| Mines                                                                                                  | ❌   |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Plinko                                                                                                 | ✅   | 8 à 16 rangées × 3 risques = 27 tables symétriques et croissantes vers les bords, retour exact de chacune entre 98,98 % et 99 % (publié dans les règles), énumération des 1 024 chemins à 10 rangées avec la vraie règle (`plinko.test.ts`) ; gains recalculés après révélation, bornes (`games.integration.test.ts`) ; vérificateur ; e2e rangées, risque, billes simultanées, solde, entraînement (`e2e/plinko.spec.ts`)                                                                                                                                                                                                                           |
| Dés                                                                                                    | ✅   | 10 000 tirages équiprobables, chance de 1 à 98 % au centième, « moins de » / « plus de » avec exactement `chance` issues gagnantes, gain = mise × 99 / chance arrondi au jeton inférieur, retour 99 % avant arrondi (`dice.test.ts`) ; gains recalculés après révélation, bornes, mise max. (`games.integration.test.ts`) ; vérificateur ; e2e chance, sens, mise, solde, entraînement (`e2e/dice.spec.ts`)                                                                                                                                                                                                                                          |
| Roue                                                                                                   | ✅   | trois roues (10, 20 et 30 cases équiprobables) dont la moyenne des multiplicateurs vaut exactement 0,99, vérifiée en entiers ; gain arrondi au jeton inférieur (`wheel.test.ts`) ; gains recalculés après révélation sur chaque risque (`games.integration.test.ts`) ; vérificateur (les trois roues) ; e2e risques, tours, solde, entraînement, sans défilement horizontal (`e2e/wheel.spec.ts`)                                                                                                                                                                                                                                                    |
| Roulette en direct                                                                                     | ❌   |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Blackjack en direct                                                                                    | ❌   |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Poker : tables                                                                                         | ❌   |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Poker : Sit & Go                                                                                       | ❌   |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Moteur commun : une transaction par partie, rejeu sans double mise, entraînement compté par le serveur | ✅   | `games.integration.test.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |

### Fiabilité et exploitation

| Point                                                                | État | Preuve                                                                                                                                                                                                                                                                         |
| -------------------------------------------------------------------- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Santé `/api/health`, métriques Prometheus privées                    | ✅   | `app.test.ts`, `db.integration.test.ts`                                                                                                                                                                                                                                        |
| Migrations sous verrou, rejouables, annulées en cas d'erreur         | ✅   | `db.integration.test.ts`                                                                                                                                                                                                                                                       |
| Déploiement en une commande, idempotent, intégré au nginx existant   | ⚠️   | `deploy.sh` exécuté en entier (`cat deploy.sh \| bash`) sur un hôte simulé : nginx déjà sur 80/443, port 3200 occupé (→ 3201/3202), réseau `glsc-games_default`, HTTPS via nginx, `/metrics` en 404, relance idempotente. Pas encore lancé sur le VPS (certbot réel non testé) |
| Sauvegardes quotidiennes vérifiées, restauration, copie hors serveur | ⚠️   | `backup`, `backups`, `restore` testés sur ce même hôte simulé (table témoin restaurée) ; copie hors serveur prise en charge mais `BACKUP_REMOTE` **à configurer**                                                                                                              |
| Premier déploiement réel                                             | ❌   |                                                                                                                                                                                                                                                                                |

### Sécurité

| Point                                 | État | Preuve                                      |
| ------------------------------------- | ---- | ------------------------------------------- |
| CSP stricte et en-têtes de sécurité   | ✅   | `next.config.ts`, e2e : zéro violation      |
| Dépendances sans vulnérabilité haute  | ✅   | `pnpm audit` bloquant en CI                 |
| Aucun secret dans le dépôt            | ✅   | `.env` généré sur le serveur                |
| Serveur autoritaire, limites de débit | ⚠️   | limite globale par IP/joueur ; jeux à venir |

### Qualité, accessibilité, appareils

| Point                                                                   | État | Preuve                                       |
| ----------------------------------------------------------------------- | ---- | -------------------------------------------- |
| TypeScript strict, ESLint typé, Prettier                                | ✅   | CI                                           |
| Tests d'intégration contre vrai Postgres et Redis, seuils de couverture | ✅   | CI (shared ≥ 98 % des lignes, server ≥ 92 %) |
| E2E ordinateur et téléphone, axe-core, CSP                              | ✅   | `e2e/smoke.spec.ts`                          |
| Téléphone : aucun défilement horizontal                                 | ✅   | `expectNoHorizontalScroll` dans chaque e2e   |
| Charge : 500 joueurs, 20 tables de poker, crash simultané               | ❌   |                                              |

### Données personnelles (RGPD)

| Point                                   | État | Preuve                                                                                                                              |
| --------------------------------------- | ---- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Export JSON, suppression du compte      | ✅   | serveur : `account.integration.test.ts`, `ledger.integration.test.ts` ; écran : téléchargement et suppression (`e2e/shell.spec.ts`) |
| Conservation limitée, purge automatique | ✅   | purge horaire : sessions expirées, temps de jeu > 90 j, invités sans session > 30 j (`account.integration.test.ts`)                 |
| `/confidentialite`, `/mentions-legales` | ✅   | `e2e/shell.spec.ts` (ordinateur, téléphone, axe)                                                                                    |
