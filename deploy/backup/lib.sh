#!/usr/bin/env bash
# ──────────────────────────────────────────────────────────────────────────
# Fonctions communes aux scripts de sauvegarde (sourcé, pas exécuté).
#
# Chaque exécution est enregistrée dans la table backup_runs de SYLAS : la
# santé du système (worker) alerte si la dernière sauvegarde a échoué ou date
# de plus de 26 h, et si aucun test de restauration n'a réussi depuis 100 jours.
# ──────────────────────────────────────────────────────────────────────────
set -Eeuo pipefail

# Environnement préparé par entrypoint.sh (indispensable sous cron).
if [ -r /etc/sylas-backup.env ]; then
  # shellcheck disable=SC1091
  . /etc/sylas-backup.env
fi

export PGHOST="${PGHOST:-db}" PGUSER="${PGUSER:-sylas}" PGDATABASE="${PGDATABASE:-sylas}"
if [ -z "${PGPASSWORD:-}" ] && [ -r /run/secrets/database_password ]; then
  PGPASSWORD="$(tr -d '\r\n' < /run/secrets/database_password)"
  export PGPASSWORD
fi

# Variables utilisées par les scripts qui sourcent ce fichier.
# shellcheck disable=SC2034
BACKUP_DIR="${BACKUP_DIR:-/backups}"
# shellcheck disable=SC2034
LOCAL_DIR="${BACKUP_DIR}/local"
# shellcheck disable=SC2034
RESTIC_TAG="sylas"

log() {
  printf '%s [%s] %s\n' "$(date -Iseconds)" "$(basename "$0" .sh)" "$*"
}

# Ouvre une ligne « en cours » dans backup_runs ; affiche son identifiant.
# $1 : nightly | manual | restore_test
run_start() {
  psql -X -v ON_ERROR_STOP=1 -qAt -v kind="$1" <<'SQL'
INSERT INTO backup_runs (kind) VALUES (:'kind') RETURNING id;
SQL
}

# Termine la ligne : run_finish <id> <ok|error> [snapshot] [taille] [message]
# Les valeurs passent par des variables psql (:'…') : jamais de SQL construit à la main.
run_finish() {
  psql -X -v ON_ERROR_STOP=1 -q \
    -v id="$1" -v status="$2" -v snapshot="${3:-}" -v size="${4:-}" -v message="${5:-}" <<'SQL'
UPDATE backup_runs
   SET status = :'status',
       finished_at = now(),
       snapshot_id = NULLIF(:'snapshot', ''),
       size_bytes = NULLIF(:'size', '')::bigint,
       message = NULLIF(left(:'message', 500), '')
 WHERE id = :'id'::bigint;
SQL
}

# Crée le dépôt restic au premier usage (restic refuse d'écraser un dépôt existant).
ensure_restic_repository() {
  if ! restic cat config > /dev/null 2>&1; then
    log "dépôt restic absent ou illisible : tentative de création (${RESTIC_REPOSITORY})"
    restic init
  fi
}
