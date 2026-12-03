# CASINO

Casino virtuel de [glsc.fr](https://glsc.fr), en ligne sur **https://casino.glsc.fr** : machines à sous, roulette,
blackjack, vidéo poker, baccarat, crash, mines, plinko, dés, roue, tables live et poker Texas Hold'em.

> **Jetons 100 % virtuels.** Ils ne s'achètent pas, ne se retirent pas, ne s'échangent pas et ne se donnent pas entre
> joueurs. Ils n'ont aucune valeur et ne donnent droit à aucun gain réel. CASINO n'est pas un jeu d'argent : aucune
> mise payante, aucun gain convertible. Réservé aux personnes majeures.

## Stack

Next.js (App Router) · Tailwind · Fastify · Socket.IO · PostgreSQL · Redis · Docker Compose · nginx ou Caddy.

```
apps/web         Site Next.js (affiche, n'invente jamais un résultat)
apps/server      API Fastify + temps réel : fait foi pour les soldes, les tirages et l'état des parties
packages/shared  Règles des jeux, barème, tirages équitables : fonctions pures, testées, partagées client/serveur
infra/           nginx, Caddy, sauvegardes
deploy.sh        Déploiement VPS en une commande
docs/DOD.md      Definition of Done et audit du produit
docs/CHARGE.md   Test de charge (500 joueurs) et arrêt brutal
docs/DEPLOIEMENT.md  Guide pas à pas de mise en ligne sur glsc.fr
tools/load/      Outil de test de charge
```

## Développement local

Prérequis : Node 22, pnpm 10, Docker (ou un Postgres 16 et un Redis 7 locaux).

```bash
cp .env.example .env
pnpm install
pnpm infra:up      # Postgres + Redis sur localhost
pnpm dev           # site :3000, serveur :3001
```

Vérifications :

```bash
pnpm ci                                   # format, lint typé, build, typecheck, tests
TEST_DATABASE_URL=postgres://… TEST_REDIS_URL=redis://… pnpm test   # + tests d'intégration (bases VIDÉES)
pnpm build && E2E_DATABASE_URL=… E2E_REDIS_URL=… pnpm e2e           # parcours réels, ordinateur et téléphone
```

## Qualité

Chaque PR suit [`docs/DOD.md`](docs/DOD.md) : CI verte (audit des dépendances bloquant, lint typé, tests unitaires et
d'intégration contre un vrai Postgres et un vrai Redis avec seuils de couverture, build, images Docker, e2e
Playwright avec axe-core et zéro violation de CSP). Le document contient aussi l'audit honnête du produit, point
par point, avec sa preuve.

## Déploiement (VPS Ubuntu/Debian)

Guide pas à pas pour glsc.fr : [`docs/DEPLOIEMENT.md`](docs/DEPLOIEMENT.md).

L'enregistrement DNS **A** `casino.glsc.fr` doit pointer vers l'IP du serveur (la même que `glsc.fr`) avant le
premier déploiement : sans lui, Let's Encrypt refuse le certificat et le script annule ses changements.

```bash
curl -fsSL https://raw.githubusercontent.com/gabinlsc/casino/main/deploy.sh \
  | sudo DOMAIN=casino.glsc.fr ACME_EMAIL=toi@exemple.fr bash
```

Idempotent : la même commande met à jour. Les secrets sont générés sur le serveur dans `/opt/casino/.env` et
conservés entre les mises à jour.

- **nginx de la machine** (s'il occupe déjà 80/443, comme sur glsc.fr) : le script **ne coupe rien**. Il ajoute un
  seul fichier pour le domaine, obtient le certificat avec certbot (renouvellement automatique), teste avec
  `nginx -t` avant de recharger et **annule ses changements en cas d'erreur**. Le site et l'API n'écoutent que sur
  `127.0.0.1` (3200 et 3201 par défaut ; un port déjà pris est sauté et le choix est mémorisé). WebSocket,
  `/metrics` masqué, `X-Forwarded-For` écrasé par l'IP réelle, IPv6 seulement si la machine le gère, syntaxe HTTP/2
  selon la version de nginx.
- **Caddy intégré** sur une machine vierge (HTTPS automatique). Forcer : `PROXY=nginx` ou `PROXY=caddy`.
- **Jeux de glsc.fr** : si le réseau Docker `glsc-games_default` existe, le serveur le rejoint (profils communs via
  `http://profiles:3301`, résultats dans `/var/lib/glsc-games/casino/results.jsonl`). `GLSC_GAMES=0` pour s'en passer.
- **Sauvegardes** : chaque nuit à 3 h 37, dump Postgres compressé, vérifié (`pg_restore --list`), gardé 14 jours dans
  `/var/backups/casino`. Postgres est la seule source de vérité des soldes ; Redis n'est pas sauvegardé.

```bash
… | sudo bash -s -- status | logs | down
… | sudo bash -s -- audit                       # audit du grand livre (lecture seule)
… | sudo bash -s -- backup                      # sauvegarde immédiate
… | sudo bash -s -- backups                     # liste
… | sudo bash -s -- restore /var/backups/casino/casino-AAAAMMJJ-HHMMSS.dump
… | sudo bash -s -- env BACKUP_REMOTE=utilisateur@machine:/chemin   # copie hors du serveur (rsync/SSH)
```
