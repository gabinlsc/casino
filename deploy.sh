#!/usr/bin/env bash
# CASINO — déploiement automatisé sur un VPS Ubuntu/Debian.
#
# Premier déploiement (en root) :
#   curl -fsSL https://raw.githubusercontent.com/gabinlsc/casino/main/deploy.sh \
#     | sudo DOMAIN=casino.glsc.fr ACME_EMAIL=toi@exemple.fr bash
#
# Mises à jour : relancer exactement la même commande (idempotent).
# Autres commandes : ... | sudo bash -s -- status | logs | audit | down | grant "Nom" <jetons>
#
# Reverse proxy : si nginx occupe déjà les ports 80/443 (autres sites sur la machine), le script s'y INTÈGRE
# (bloc `server` dédié + certificat Let's Encrypt, aucun autre site touché). Sinon, Caddy intégré gère HTTPS.
# Forcer un mode : PROXY=nginx|caddy. Ports locaux en mode nginx : WEB_PORT (3200), API_PORT (3201) ;
# s'ils sont déjà pris, les suivants libres sont choisis automatiquement et mémorisés dans .env.
# E-mail Let's Encrypt (facultatif) : ACME_EMAIL=toi@exemple.fr
#
# Jeux de glsc.fr sur la même machine (réseau Docker glsc-games_default) : profils communs et classements de
# games.glsc.fr activés automatiquement (GLSC_GAMES=0 pour s'en passer).
#
# Jetons 100 % virtuels : aucun paiement à configurer, il n'y en a pas et il n'y en aura jamais.
#
# Variables : DOMAIN (requis) · BRANCH (main) · INSTALL_DIR (/opt/casino)
#             DISABLE_HOST_WEBSERVER=1 (arrête et désactive nginx/apache de l'hôte)

# Tout le script est entre { … } : bash le lit donc EN ENTIER avant de l'exécuter. Indispensable avec
# `curl … | bash`, sinon une commande qui lit l'entrée standard (docker compose exec…) avale la suite du script.
{
set -euo pipefail

REPO="${REPO:-gabinlsc/casino}"
BRANCH="${BRANCH:-main}"
INSTALL_DIR="${INSTALL_DIR:-/opt/casino}"
CMD="${1:-deploy}"

log() { printf '\033[1;34m[casino]\033[0m %s\n' "$*"; }
die() { printf '\033[1;31m[casino] ERREUR:\033[0m %s\n' "$*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || die "À lancer en root (sudo)."

# Réseau Docker des jeux de glsc.fr (projet compose « glsc-games », service « profiles »).
GLSC_NETWORK=glsc-games_default
glsc_network_up() { docker network inspect "$GLSC_NETWORK" >/dev/null 2>&1; }

compose() {
  local files=(-f docker-compose.yml)
  # Mode « nginx de l'hôte » : pas de Caddy, le front et l'API n'écoutent que sur 127.0.0.1.
  if [ -f "$INSTALL_DIR/.env" ] && grep -q '^PROXY_MODE=nginx' "$INSTALL_DIR/.env"; then
    files+=(-f docker-compose.nginx.yml)
  fi
  # Jeux de glsc.fr sur la même machine : profils communs + classements de games.glsc.fr.
  if ! grep -qs '^GLSC_GAMES=0' "$INSTALL_DIR/.env" && glsc_network_up; then
    files+=(-f docker-compose.glsc.yml)
  fi
  (cd "$INSTALL_DIR" && docker compose "${files[@]}" "$@")
}


# ---------- Intégration au nginx de l'hôte (certificat Let's Encrypt + bloc `server` dédié) ----------
# Ne modifie AUCUN autre site : un seul fichier, propre à notre domaine. Toute erreur de configuration annule
# nos changements (restauration de l'état précédent) avant de recharger nginx.
version_ge() { [ "$(printf '%s\n%s\n' "$2" "$1" | sort -V | head -n1)" = "$2" ]; }

setup_host_nginx() {
  local domain="$1" web_port="$2" api_port="$3"
  local tmpl="$INSTALL_DIR/infra/nginx" name="casino-$1.conf" target link="" backup="" ver http2_listen="" http2_line
  command -v nginx >/dev/null || die "nginx introuvable alors qu'il occupe les ports 80/443."
  if [ -d /etc/nginx/sites-available ] && [ -d /etc/nginx/sites-enabled ]; then
    target="/etc/nginx/sites-available/$name"; link="/etc/nginx/sites-enabled/$name"
  else
    target="/etc/nginx/conf.d/$name"
  fi

  nginx -t >/dev/null 2>&1 || { nginx -t; die "La configuration nginx actuelle est déjà en erreur : rien n'a été modifié. Corrige-la puis relance."; }

  ver=$(nginx -v 2>&1 | sed -E 's|.*/([0-9]+\.[0-9]+\.[0-9]+).*|\1|')
  if version_ge "$ver" 1.25.1; then http2_line="http2 on;"; else http2_listen=" http2"; http2_line=""; fi

  # IPv6 : les lignes `listen [::]` ne sont émises que si la machine le gère (sinon nginx refuse de démarrer).
  local ipv6_filter="s/^//" # sans effet (et surtout pas « b », qui sauterait toutes les substitutions)
  grep -q . /proc/net/if_inet6 2>/dev/null || ipv6_filter='/\[::\]/d'
  render() {
    sed -e "$ipv6_filter" -e "s|__DOMAIN__|$domain|g" -e "s|__WEB_PORT__|$web_port|g" -e "s|__API_PORT__|$api_port|g" \
        -e "s|__HTTP2_LISTEN__|$http2_listen|g" -e "s|__HTTP2_DIRECTIVE__|$http2_line|" "$1"
  }
  [ -f "$target" ] && { backup=$(mktemp); cp "$target" "$backup"; }
  rollback() {
    if [ -n "$backup" ]; then cp "$backup" "$target"; else rm -f "$target"; fi
    [ -z "$link" ] || { [ -n "$backup" ] || rm -f "$link"; }
  }
  apply() { # $1 = gabarit ; installe, teste, recharge — ou annule
    render "$1" >"$target"
    [ -z "$link" ] || ln -sfn "$target" "$link"
    if ! nginx -t >/dev/null 2>&1; then
      nginx -t || true
      rollback
      die "La configuration nginx générée est invalide : changements annulés, tes autres sites ne sont pas touchés."
    fi
    systemctl reload nginx || nginx -s reload
  }

  mkdir -p /var/www/certbot
  if [ ! -f "/etc/letsencrypt/live/$domain/fullchain.pem" ]; then
    log "Certificat HTTPS : préparation du défi Let's Encrypt pour $domain…"
    apply "$tmpl/casino.http.conf.tmpl"
    command -v certbot >/dev/null || { log "Installation de certbot…"; apt-get install -y -qq certbot; }
    local email_args=(--register-unsafely-without-email)
    [ -z "${ACME_EMAIL:-}" ] || email_args=(-m "$ACME_EMAIL")
    if ! certbot certonly --webroot -w /var/www/certbot -d "$domain" "${email_args[@]}" --agree-tos --non-interactive \
         --deploy-hook "systemctl reload nginx"; then
      rollback
      systemctl reload nginx || true
      die "Certificat refusé. Vérifie que le DNS de $domain pointe bien vers ce serveur (enregistrement A), puis relance."
    fi
    systemctl enable --now certbot.timer >/dev/null 2>&1 || true
  fi
  log "Configuration nginx de $domain…"
  apply "$tmpl/casino.conf.tmpl"
  [ -z "$backup" ] || rm -f "$backup"
}

# Écrit ou remplace KEY=VALUE dans .env (valeur échappée pour sed).
set_env() {
  local k="$1" v="$2" f="$INSTALL_DIR/.env" esc
  esc=$(printf '%s' "$v" | sed -e 's/[\\&|]/\\&/g')
  if grep -q "^${k}=" "$f"; then sed -i "s|^${k}=.*|${k}=${esc}|" "$f"; else printf '%s=%s\n' "$k" "$v" >>"$f"; fi
}

case "$CMD" in
  status) compose ps; exit 0 ;;
  # Sauvegardes de la base (chaque nuit à 3 h 37, 14 jours gardés dans /var/backups/casino) :
  #   ... | sudo bash -s -- backup            sauvegarde immédiate
  #   ... | sudo bash -s -- backups           liste des sauvegardes
  #   ... | sudo bash -s -- restore <fichier> restauration (une sauvegarde de l'état actuel est faite avant)
  backup) export INSTALL_DIR; bash "$INSTALL_DIR/infra/backup/backup.sh"; exit 0 ;;
  backups) ls -lh /var/backups/casino/ 2>/dev/null || log "Aucune sauvegarde pour l'instant."; exit 0 ;;
  restore)
    shift
    [ -n "${1:-}" ] || die "usage : restore /var/backups/casino/casino-AAAAMMJJ-HHMMSS.dump"
    export INSTALL_DIR; bash "$INSTALL_DIR/infra/backup/restore.sh" "$1"
    exit 0
    ;;
  logs) compose logs -f --tail=100; exit 0 ;;
  # Audit du grand livre (lecture seule) : chaque jeton créé, misé, gagné est-il bien compté ?
  audit) compose exec -T server node dist/audit.js </dev/null; exit 0 ;;
  down) compose down; exit 0 ;;
  # Cadeau de la maison : ajoute des jetons (virtuels, sans valeur) à un profil glsc.fr, tracé au grand livre.
  #   ... | sudo bash -s -- grant "Nom affiché" 10000
  grant)
    name="${2:-}" amount="${3:-}"
    if [ -z "$name" ] || ! [[ "$amount" =~ ^[1-9][0-9]{0,7}$ ]]; then
      die 'usage : grant "Nom affiché du profil" <jetons>'
    fi
    [ -f "$INSTALL_DIR/infra/admin/grant.sql" ] \
      || die "Version installée trop ancienne pour cette commande : mets d'abord à jour (relance le déploiement), puis recommence."
    # shellcheck disable=SC2016 # variables développées dans le conteneur
    compose exec -T -e GRANT_NAME="$name" -e GRANT_AMOUNT="$amount" postgres sh -c \
      'psql -q -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v name="$GRANT_NAME" -v amount="$GRANT_AMOUNT" -f -' \
      <"$INSTALL_DIR/infra/admin/grant.sql"
    exit 0
    ;;
  # Modifie la configuration puis redémarre le serveur :
  #   ... | sudo bash -s -- env BACKUP_REMOTE=utilisateur@machine:/chemin LOG_LEVEL=debug
  env)
    shift
    [ "$#" -gt 0 ] || die "usage : env CLE=VALEUR [CLE=VALEUR ...]"
    [ -f "$INSTALL_DIR/.env" ] || die "Pas encore déployé : lance d'abord le déploiement."
    for kv in "$@"; do
      case "$kv" in *=*) set_env "${kv%%=*}" "${kv#*=}" ;; *) die "Format attendu CLE=VALEUR : $kv" ;; esac
    done
    compose up -d --force-recreate server
    log "Configuration mise à jour, serveur redémarré."
    exit 0
    ;;
  deploy) ;;
  *) die "Commande inconnue : $CMD (deploy|status|logs|audit|grant|down|env|backup|backups|restore)" ;;
esac

# ---------- 1. Paquets de base + Docker ----------
if ! command -v apt-get >/dev/null; then die "Seuls Debian/Ubuntu sont supportés."; fi
export DEBIAN_FRONTEND=noninteractive
if ! command -v git >/dev/null || ! command -v curl >/dev/null || ! command -v openssl >/dev/null \
  || ! command -v rsync >/dev/null; then
  log "Installation de git, curl, openssl, rsync…"
  apt-get update -qq
  apt-get install -y -qq git curl openssl ca-certificates rsync
fi

if ! command -v docker >/dev/null || ! docker compose version >/dev/null 2>&1; then
  log "Installation de Docker (script officiel)…"
  curl -fsSL https://get.docker.com | sh
fi
systemctl enable --now docker >/dev/null 2>&1 || true

# ---------- 2. Reverse proxy : Caddy intégré, ou le nginx déjà présent sur la machine ----------
# Si nginx occupe les ports 80/443 (autres sites hébergés), on NE le coupe PAS : on s'y intègre avec un bloc
# `server` dédié à notre domaine. Sinon, Caddy (inclus dans le compose) prend les ports et gère HTTPS seul.
port_busy() { ss -ltnH "( sport = :$1 )" 2>/dev/null | grep -q .; }
ours_running() { docker ps --format '{{.Names}}' 2>/dev/null | grep -q "^casino-$1"; }

PROXY_MODE="${PROXY:-}"
if [ -z "$PROXY_MODE" ] && [ -f "$INSTALL_DIR/.env" ]; then
  PROXY_MODE=$(grep '^PROXY_MODE=' "$INSTALL_DIR/.env" | cut -d= -f2 || true)
fi
if [ -z "$PROXY_MODE" ]; then
  if ! { port_busy 80 || port_busy 443; } || ours_running caddy; then
    PROXY_MODE=caddy
  elif ss -ltnpH "( sport = :80 or sport = :443 )" 2>/dev/null | grep -q nginx; then
    PROXY_MODE=nginx
  elif [ "${DISABLE_HOST_WEBSERVER:-0}" = "1" ]; then
    log "Arrêt du serveur web de l'hôte (DISABLE_HOST_WEBSERVER=1)…"
    for svc in apache2 httpd; do systemctl disable --now "$svc" >/dev/null 2>&1 || true; done
    PROXY_MODE=caddy
  else
    ss -ltnp "( sport = :80 or sport = :443 )" || true
    die "Les ports 80/443 sont occupés par un autre serveur web que nginx. Libère-les, ou relance avec DISABLE_HOST_WEBSERVER=1 (coupe ce serveur : tes autres sites seront indisponibles)."
  fi
fi
case "$PROXY_MODE" in caddy|nginx) ;; *) die "PROXY doit valoir caddy ou nginx (reçu : $PROXY_MODE)" ;; esac
log "Reverse proxy : $PROXY_MODE"

# Ports locaux (127.0.0.1 uniquement) : ceux passés en argument, sinon ceux mémorisés dans .env, sinon 3200/3201.
# Sur glsc.fr, 3100-3104 et 3300-3303 sont déjà pris par les autres jeux : un port occupé est sauté automatiquement.
# S'ils sont déjà pris par un autre programme, on cherche automatiquement les suivants qui sont libres.
stored_port() { if [ -f "$INSTALL_DIR/.env" ]; then grep "^$1=" "$INSTALL_DIR/.env" | cut -d= -f2 || true; fi; }
TAKEN_PORTS=" "
pick_port() { # pick_port <VARIABLE> <défaut> <conteneur> : garde le port voulu s'il est libre, sinon prend le suivant libre
  local var=$1 wanted pt
  wanted="${!var:-$(stored_port "$var")}"
  wanted="${wanted:-$2}"
  pt=$wanted
  if ! ours_running "$3"; then # si c'est notre propre conteneur qui l'occupe, on le garde tel quel
    while port_busy "$pt" || [[ "$TAKEN_PORTS" == *" $pt "* ]]; do
      pt=$((pt + 1))
      [ "$pt" -le 65000 ] || die "Aucun port local libre trouvé à partir de $wanted."
    done
    [ "$pt" = "$wanted" ] || log "Port local $wanted déjà utilisé → $var=$pt"
  fi
  TAKEN_PORTS+="$pt "
  printf -v "$var" '%s' "$pt"
}
WEB_PORT="${WEB_PORT:-}"; API_PORT="${API_PORT:-}"
pick_port WEB_PORT 3200 web
pick_port API_PORT 3201 server
if [ "$PROXY_MODE" = nginx ]; then log "Ports locaux : front $WEB_PORT, API $API_PORT"; fi

# Jeux de glsc.fr sur cette machine (+4, Le Président, CONQUEST…) : CASINO partage leurs profils et leurs classements.
# Détecté à chaque déploiement (réseau Docker des jeux présent) ; GLSC_GAMES=0 le désactive (mémorisé), =1 le réactive.
if [ "$(stored_port GLSC_GAMES)" != 0 ] || [ "${GLSC_GAMES:-}" = 1 ]; then
  if glsc_network_up; then
    log "Jeux de glsc.fr détectés : profils communs et classements de games.glsc.fr activés."
    # Seul dossier où le serveur écrit (results.jsonl), lu par la sonde de admin.glsc.fr. 1000 = utilisateur « node ».
    install -d -m 0750 -o 1000 -g 1000 /var/lib/glsc-games/casino
  fi
fi

# ---------- 3. Pare-feu (si ufw est actif) ----------
if [ "$PROXY_MODE" = caddy ] && command -v ufw >/dev/null && ufw status | grep -q "Status: active"; then
  log "Ouverture des ports 22, 80, 443 dans ufw…"
  ufw allow 22/tcp >/dev/null; ufw allow 80/tcp >/dev/null
  ufw allow 443/tcp >/dev/null; ufw allow 443/udp >/dev/null
fi

# ---------- 4. Code source ----------
if [ -d "$INSTALL_DIR/.git" ]; then
  log "Mise à jour du code ($BRANCH)…"
  git -C "$INSTALL_DIR" fetch --depth 1 origin "$BRANCH"
  git -C "$INSTALL_DIR" reset --hard FETCH_HEAD
else
  log "Clonage de $REPO dans $INSTALL_DIR…"
  git clone --depth 1 --branch "$BRANCH" "https://github.com/$REPO.git" "$INSTALL_DIR"
fi

# ---------- 5. Configuration (.env) ----------
ENV_FILE="$INSTALL_DIR/.env"
if [ ! -f "$ENV_FILE" ]; then
  DOMAIN="${DOMAIN:-}"
  if [ -z "$DOMAIN" ] && [ -r /dev/tty ]; then
    read -r -p "Nom de domaine (DNS A déjà pointé vers ce serveur) : " DOMAIN </dev/tty
  fi
  [ -n "$DOMAIN" ] || die "DOMAIN requis (ex: DOMAIN=casino.example.com)."
  log "Génération de $ENV_FILE avec des secrets aléatoires…"
  umask 077
  cat >"$ENV_FILE" <<EOF
DOMAIN=$DOMAIN
NODE_ENV=production
LOG_LEVEL=info
SESSION_SECRET=$(openssl rand -hex 32)
POSTGRES_USER=casino
POSTGRES_PASSWORD=$(openssl rand -hex 24)
POSTGRES_DB=casino
REDIS_PASSWORD=$(openssl rand -hex 24)
BACKUP_REMOTE=${BACKUP_REMOTE:-}
PROXY_MODE=$PROXY_MODE
WEB_PORT=$WEB_PORT
API_PORT=$API_PORT
EOF
  umask 022
else
  log "$ENV_FILE existant conservé (secrets inchangés)."
  if [ -n "${DOMAIN:-}" ]; then
    set_env DOMAIN "$DOMAIN"
  fi
  # Mode de proxy et ports locaux : mémorisés au premier déploiement, jamais modifiés ensuite sans le demander.
  grep -q '^PROXY_MODE=' "$ENV_FILE" || set_env PROXY_MODE "$PROXY_MODE"
  # Ports locaux : résolus plus haut (mémorisés, ou décalés s'ils ont été pris entre-temps par un autre programme).
  set_env WEB_PORT "$WEB_PORT"
  set_env API_PORT "$API_PORT"
  [ -z "${PROXY:-}" ] || set_env PROXY_MODE "$PROXY_MODE"
  # Options passées à la volée : appliquées sans toucher aux secrets existants.
  for key in LOG_LEVEL BACKUP_REMOTE; do
    if [ -n "${!key:-}" ]; then set_env "$key" "${!key}"; fi
  done
fi
# Choix explicite pour les jeux de glsc.fr (sinon : détection automatique à chaque déploiement).
case "${GLSC_GAMES:-}" in 0|1) set_env GLSC_GAMES "$GLSC_GAMES" ;; esac

# ---------- 6. Build + démarrage ----------
log "Build et démarrage des conteneurs (quelques minutes la première fois)…"
compose up -d --build --remove-orphans

log "Attente de la santé du serveur…"
for _ in $(seq 1 60); do
  if [ "$(docker inspect -f '{{.State.Health.Status}}' casino-server-1 2>/dev/null)" = "healthy" ]; then
    break
  fi
  sleep 2
done

[ "$(docker inspect -f '{{.State.Health.Status}}' casino-server-1 2>/dev/null)" = "healthy" ] \
  || die "Le serveur n'est pas en bonne santé après 2 minutes : voir … | sudo bash -s -- logs"
compose ps

DOMAIN_FINAL="$(grep '^DOMAIN=' "$ENV_FILE" | cut -d= -f2)"
if grep -q '^PROXY_MODE=nginx' "$ENV_FILE"; then
  setup_host_nginx "$DOMAIN_FINAL" "$(grep '^WEB_PORT=' "$ENV_FILE" | cut -d= -f2)" "$(grep '^API_PORT=' "$ENV_FILE" | cut -d= -f2)"
fi
log "Terminé → https://$DOMAIN_FINAL"
# Sauvegarde quotidienne de la base (Postgres) : 3 h 37 (CONQUEST sauvegarde à 3 h 17), 14 jours conservés. Idempotent.
cat >/etc/cron.d/casino-backup <<CRON
# CASINO : sauvegarde de la base (installé par deploy.sh). Restaurer : deploy.sh restore <fichier>
37 3 * * * root INSTALL_DIR=$INSTALL_DIR bash $INSTALL_DIR/infra/backup/backup.sh >>/var/log/casino-backup.log 2>&1
CRON
chmod 644 /etc/cron.d/casino-backup
log "Sauvegarde automatique : chaque nuit dans /var/backups/casino (14 jours). Restaurer : ... | bash -s -- restore <fichier>"
grep -q '^BACKUP_REMOTE=.' "$ENV_FILE" \
  || log "⚠ Aucune copie hors du serveur : … | sudo bash -s -- env BACKUP_REMOTE=utilisateur@machine:/chemin"
docker image prune -f >/dev/null 2>&1 || true
exit 0
}
