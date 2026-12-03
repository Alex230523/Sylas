#!/usr/bin/env bash
# ──────────────────────────────────────────────────────────────────────────
# Restauration RÉELLE de Paperless-ngx (lot 3) : sa base, et ses fichiers mis
# de côté pour être remis en place. Procédure complète :
# docs/runbooks/restaurer.md, section « Paperless-ngx ». En bref :
#
#   docker compose --profile documents stop paperless
#   docker compose run --rm backup restore-paperless.sh latest --confirmer
#   (remettre data/backups/restauration-paperless/paperless/media dans data/paperless/media)
#   docker compose --profile documents up -d
#
# Source possible : latest, un identifiant d'instantané (base ET fichiers), ou
# un dump local, comme le dump de sécurité d'une restauration précédente (la
# base seule : c'est ainsi qu'on revient en arrière).
#
# La base est restaurée dans une base NEUVE, puis échangée avec l'actuelle en
# une transaction : en cas d'erreur, la base actuelle reste telle quelle, et
# une table créée depuis la sauvegarde (Paperless mis à jour entre-temps) ne
# traîne pas dans la base restaurée. Un dump de sécurité de l'état actuel est
# pris avant. Les fichiers sont extraits dans le dossier des sauvegardes (le
# conteneur ne voit ceux de Paperless qu'en lecture seule).
# ──────────────────────────────────────────────────────────────────────────
# shellcheck source=lib.sh
. /usr/local/bin/lib.sh

source_ref="${1:-}"
if [ -z "$source_ref" ] || [ "${2:-}" != "--confirmer" ]; then
  echo "Usage : restore-paperless.sh <latest|identifiant|/backups/local/fichier.dump> --confirmer" >&2
  echo "ATTENTION : remplace la base actuelle de Paperless. Lire docs/runbooks/restaurer.md." >&2
  exit 2
fi
if [ "$(psql -X -qAt -c "SELECT count(*) FROM pg_database WHERE datname = 'paperless'")" != "1" ]; then
  log "la base « paperless » n'existe pas : la créer d'abord (docker compose --profile documents run --rm paperless-db-init)"
  exit 1
fi
# Vérifié avant le téléchargement : l'échange des bases échouerait à la toute fin.
if [ "$(psql -X -qAt -c "SELECT count(*) FROM pg_stat_activity WHERE datname = 'paperless'")" != "0" ]; then
  log "Paperless utilise encore sa base : l'arrêter d'abord (docker compose --profile documents stop paperless)"
  exit 1
fi

target="${BACKUP_DIR}/restauration-paperless"
extracted=""
if [ -f "$source_ref" ]; then
  dump="$source_ref"
else
  snapshot="$source_ref"
  if [ "$snapshot" = "latest" ]; then
    snapshot="$(restic snapshots --json --host sylas --tag "$RESTIC_TAG" --latest 1 | jq -r 'max_by(.time) | .id // empty')"
    if [ -z "$snapshot" ]; then log "aucun instantané restic"; exit 1; fi
  fi
  rm -rf "$target"
  log "récupération de l'instantané ${snapshot} (base et fichiers de Paperless)"
  restic restore "$snapshot" --target "$target" --include '/backups/local/paperless-*.dump' --include /paperless/media
  dump="$(find "$target" -name 'paperless-*.dump' -type f | sort | tail -n 1)"
  if [ -z "$dump" ]; then log "cet instantané ne contient pas de base Paperless"; exit 1; fi
  extracted=1
fi
pg_restore --list "$dump" > /dev/null

mkdir -p "$LOCAL_DIR"
safety="${LOCAL_DIR}/avant-restauration-paperless-$(date +%Y-%m-%dT%H%M%S).dump"
log "dump de sécurité de l'état actuel : ${safety}"
pg_dump --dbname=paperless --format=custom --compress=0 --file="$safety"

# Une restauration interrompue ne laisse pas de base à moitié remplie derrière elle.
trap 'log "ÉCHEC de la restauration de Paperless"; psql -X -q -c "DROP DATABASE IF EXISTS paperless_restauration" > /dev/null 2>&1 || true' ERR

log "restauration de $(basename "$dump") dans une base neuve…"
psql -X -q -v ON_ERROR_STOP=1 <<'SQL'
SET client_min_messages = warning;
DROP DATABASE IF EXISTS paperless_restauration;
CREATE DATABASE paperless_restauration OWNER paperless ENCODING 'UTF8';
SQL
# Tout appartient au rôle de Paperless, comme s'il l'avait créé lui-même.
pg_restore --dbname=paperless_restauration --no-owner --role=paperless --single-transaction --exit-on-error "$dump"
if [ -n "$extracted" ]; then rm -f "$dump"; fi

log "échange avec la base actuelle"
psql -X -q -v ON_ERROR_STOP=1 <<'SQL'
SET client_min_messages = warning;
DROP DATABASE IF EXISTS paperless_avant_restauration;
BEGIN;
ALTER DATABASE paperless RENAME TO paperless_avant_restauration;
ALTER DATABASE paperless_restauration RENAME TO paperless;
-- Une base neuve s'ouvre à tous les rôles : mêmes droits que paperless-db-init.
REVOKE CONNECT ON DATABASE paperless FROM PUBLIC;
GRANT CONNECT ON DATABASE paperless TO paperless;
COMMIT;
DROP DATABASE paperless_avant_restauration;
SQL
trap - ERR

if [ -z "$extracted" ]; then
  log "base restaurée depuis $(basename "$dump") ; les fichiers de Paperless n'ont pas été touchés"
elif [ -d "${target}/paperless/media" ]; then
  log "fichiers de Paperless extraits dans ${target}/paperless/media : les remettre dans data/paperless/media (voir le runbook)"
else
  log "aucun fichier de Paperless dans cet instantané"
fi
log "restauration de la base de Paperless terminée"
