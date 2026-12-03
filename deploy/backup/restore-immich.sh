#!/usr/bin/env bash
# ──────────────────────────────────────────────────────────────────────────
# Restauration d'Immich (lot 6) : extrait la photothèque d'un instantané et
# contrôle le dernier export de sa base, pour les remettre en place à la main
# (le conteneur de sauvegarde ne voit data/immich/library qu'en lecture
# seule). Procédure complète : docs/runbooks/restaurer.md, section « Immich ».
# En bref :
#
#   docker compose --profile photos stop immich-server immich-machine-learning
#   docker compose run --rm backup restore-immich.sh latest
#   (remettre data/backups/restauration-immich/library dans data/immich/library,
#    puis recharger la base d'Immich depuis library/backups)
#
# Les vignettes et les vidéos réencodées ne sont pas sauvegardées : Immich
# les refait. Rien n'est remplacé par ce script : seule l'extraction
# précédente l'est.
# ──────────────────────────────────────────────────────────────────────────
# shellcheck source=lib.sh
. /usr/local/bin/lib.sh

snapshot="${1:-}"
if [ -z "$snapshot" ]; then
  echo "Usage : restore-immich.sh <latest|identifiant>" >&2
  exit 2
fi
if [ "$snapshot" = "latest" ]; then
  snapshot="$(restic snapshots --json --host sylas --tag "$RESTIC_TAG" --latest 1 | jq -r 'max_by(.time) | .id // empty')"
  if [ -z "$snapshot" ]; then log "aucun instantané restic"; exit 1; fi
fi

target="${BACKUP_DIR}/restauration-immich"
rm -rf "$target"
log "récupération de la photothèque d'Immich dans l'instantané ${snapshot}"
restic restore "$snapshot" --target "$target" --include /immich/library
if [ ! -d "${target}/immich/library" ]; then log "cet instantané ne contient pas Immich"; exit 1; fi
mv "${target}/immich/library" "${target}/library"
rmdir "${target}/immich"

# L'export de la base que fait Immich chaque nuit (library/backups) : le plus récent doit être lisible.
dump="$(find "${target}/library/backups" -maxdepth 1 -name 'immich-db-backup-*.sql.gz' -type f 2> /dev/null | sort | tail -n 1)"
if [ -z "$dump" ]; then
  log "aucun export de la base d'Immich dans cet instantané : les photos sont là, mais albums et réglages devront être refaits"
  exit 1
fi
if ! gzip -t "$dump"; then
  log "export de la base abîmé : ${dump#"${target}"/} ; essayer un instantané plus ancien"
  exit 1
fi
log "photothèque extraite dans ${target}/library ; base d'Immich : ${dump#"${target}"/} (voir le runbook)"
