#!/usr/bin/env bash
# ──────────────────────────────────────────────────────────────────────────
# Restauration RÉELLE de la base de SYLAS (remplace les données actuelles).
# Procédure complète : docs/runbooks/restaurer.md. En bref :
#
#   docker compose stop web worker
#   docker compose run --rm backup restore.sh latest --confirmer
#   docker compose up -d
#
# Source possible :
#   latest                  dernier instantané restic (Storage Box)
#   <identifiant>           un instantané précis (restic snapshots)
#   /backups/local/….dump   un dump local du NAS (si la Storage Box est injoignable)
#
# La restauration se fait en UNE transaction : en cas d'erreur, la base reste
# telle qu'elle était. Un dump de sécurité de l'état actuel est pris avant.
# ──────────────────────────────────────────────────────────────────────────
# shellcheck source=lib.sh
. /usr/local/bin/lib.sh

source_ref="${1:-}"
if [ -z "$source_ref" ] || [ "${2:-}" != "--confirmer" ]; then
  echo "Usage : restore.sh <latest|identifiant|/backups/local/fichier.dump> --confirmer" >&2
  echo "ATTENTION : remplace les données actuelles de SYLAS. Lire docs/runbooks/restaurer.md." >&2
  exit 2
fi

work="$(mktemp -d /tmp/restauration.XXXXXX)"
trap 'rm -rf "$work"' EXIT

if [ -f "$source_ref" ]; then
  dump="$source_ref"
else
  snapshot="$source_ref"
  if [ "$snapshot" = "latest" ]; then
    snapshot="$(restic snapshots --json --host sylas --tag "$RESTIC_TAG" --latest 1 | jq -r 'max_by(.time) | .id // empty')"
    if [ -z "$snapshot" ]; then log "aucun instantané restic"; exit 1; fi
  fi
  log "récupération de l'instantané ${snapshot}"
  # Le dump seul : l'instantané contient aussi les fichiers de Paperless (lot 3), parfois lourds.
  restic restore "$snapshot" --target "${work}/restic" --include '/backups/local/sylas-*.dump'
  dump="$(find "${work}/restic" -name 'sylas-*.dump' -type f | sort | tail -n 1)"
fi
if [ -z "$dump" ] || [ ! -f "$dump" ]; then log "aucun dump trouvé"; exit 1; fi
pg_restore --list "$dump" > /dev/null

mkdir -p "$LOCAL_DIR"
safety="${LOCAL_DIR}/avant-restauration-$(date +%Y-%m-%dT%H%M%S).dump"
log "dump de sécurité de l'état actuel : ${safety}"
pg_dump --format=custom --compress=0 --file="$safety"

# Le rôle de lecture des proches (lot 16) vit dans le serveur, pas dans le dump :
# le dump lui accorde des droits, il doit donc exister avant la restauration.
psql -X -v ON_ERROR_STOP=1 -q <<'SQL'
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sylas_member') THEN CREATE ROLE sylas_member NOLOGIN NOINHERIT; END IF; END $$;
SQL
log "restauration de $(basename "$dump") dans la base ${PGDATABASE}…"
pg_restore --dbname="$PGDATABASE" --clean --if-exists --no-owner --single-transaction --exit-on-error "$dump"
log "restauration terminée. Relancer SYLAS : docker compose up -d"
