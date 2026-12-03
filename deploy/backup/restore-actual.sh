#!/usr/bin/env bash
# ──────────────────────────────────────────────────────────────────────────
# Restauration d'Actual Budget (lot 4) : extrait ses données d'un instantané
# et contrôle leurs bases, pour les remettre en place à la main (le conteneur
# de sauvegarde ne voit data/actual qu'en lecture seule). Procédure complète :
# docs/runbooks/restaurer.md, section « Actual Budget ». En bref :
#
#   docker compose --profile finances stop actual
#   docker compose run --rm backup restore-actual.sh latest
#   (remettre data/backups/restauration-actual/actual dans data/actual)
#   docker compose --profile finances up -d actual
#
# Rien n'est remplacé par ce script : seule l'extraction précédente l'est.
# ──────────────────────────────────────────────────────────────────────────
# shellcheck source=lib.sh
. /usr/local/bin/lib.sh

snapshot="${1:-}"
if [ -z "$snapshot" ]; then
  echo "Usage : restore-actual.sh <latest|identifiant>" >&2
  exit 2
fi
if [ "$snapshot" = "latest" ]; then
  snapshot="$(restic snapshots --json --host sylas --tag "$RESTIC_TAG" --latest 1 | jq -r 'max_by(.time) | .id // empty')"
  if [ -z "$snapshot" ]; then log "aucun instantané restic"; exit 1; fi
fi

target="${BACKUP_DIR}/restauration-actual"
rm -rf "$target"
log "récupération des données d'Actual dans l'instantané ${snapshot}"
restic restore "$snapshot" --target "$target" --include /actual
if [ ! -d "${target}/actual" ]; then log "cet instantané ne contient pas Actual Budget"; exit 1; fi

bases=0
while IFS= read -r -d '' base; do
  if [ "$(sqlite3 -readonly "$base" 'PRAGMA integrity_check')" != "ok" ]; then
    log "base abîmée dans cet instantané : ${base#"${target}"/} ; essayer un instantané plus ancien"
    exit 1
  fi
  bases=$((bases + 1))
done < <(find "${target}/actual" -name '*.sqlite' -type f -print0)
log "données d'Actual extraites dans ${target}/actual (${bases} base(s) intègre(s)) : les remettre dans data/actual (voir le runbook)"
