#!/usr/bin/env bash
# Démarre la pile complète des tests de bout en bout (après `pnpm build`) : base de test remise à zéro, serveur,
# site Next (production) et proxy même origine sur :8080.
# Nécessite E2E_DATABASE_URL et E2E_REDIS_URL (la base et la base Redis ciblées sont VIDÉES).
set -euo pipefail
cd "$(dirname "$0")/.."
: "${E2E_DATABASE_URL:?E2E_DATABASE_URL requis (base vidée)}"
: "${E2E_REDIS_URL:?E2E_REDIS_URL requis (base Redis vidée)}"

export NODE_ENV=production LOG_LEVEL=warn
export DATABASE_URL="$E2E_DATABASE_URL" REDIS_URL="$E2E_REDIS_URL"
export SESSION_SECRET=e2e-secret-e2e-secret-e2e-secret-e2e PUBLIC_URL=http://localhost:8080
# Profils glsc.fr simulés (service factice lancé par e2e/profiles-stub.mjs) : connexion automatique testée de bout en bout.
export PROFILES_URL=http://127.0.0.1:3399
# Chaque test entre en invité depuis la même adresse : pas de limite de création de comptes ici.
export GUEST_SIGNUPS_PER_HOUR=100000

psql "$DATABASE_URL" -qc 'DROP SCHEMA public CASCADE; CREATE SCHEMA public;' >/dev/null
redis-cli -u "$REDIS_URL" FLUSHDB >/dev/null

trap 'kill 0' EXIT
node e2e/profiles-stub.mjs &
node apps/server/dist/index.js &
(cd apps/web && PORT=3000 HOSTNAME=127.0.0.1 npx next start >/dev/null) &
node e2e/proxy.mjs &
wait
