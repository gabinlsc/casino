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
