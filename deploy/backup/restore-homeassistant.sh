#!/usr/bin/env bash
# ──────────────────────────────────────────────────────────────────────────
# Restauration de Home Assistant (lot 9) : extrait sa configuration d'un
# instantané (sans son historique, jamais sauvegardé), pour la remettre en
# place à la main (le conteneur de sauvegarde ne voit data/homeassistant qu'en
# lecture seule). Procédure complète : docs/runbooks/restaurer.md, section
# « Home Assistant ». En bref :
#
#   docker compose --profile maison stop homeassistant
#   docker compose run --rm backup restore-homeassistant.sh latest
#   (remettre data/backups/restauration-homeassistant/homeassistant dans data/homeassistant)
#   docker compose --profile maison up -d homeassistant
#
# Rien n'est remplacé par ce script : seule l'extraction précédente l'est.
# ──────────────────────────────────────────────────────────────────────────
# shellcheck source=lib.sh
. /usr/local/bin/lib.sh

snapshot="${1:-}"
if [ -z "$snapshot" ]; then
  echo "Usage : restore-homeassistant.sh <latest|identifiant>" >&2
  exit 2
fi
if [ "$snapshot" = "latest" ]; then
  snapshot="$(restic snapshots --json --host sylas --tag "$RESTIC_TAG" --latest 1 | jq -r 'max_by(.time) | .id // empty')"
  if [ -z "$snapshot" ]; then log "aucun instantané restic"; exit 1; fi
fi

target="${BACKUP_DIR}/restauration-homeassistant"
rm -rf "$target"
log "récupération de la configuration de Home Assistant dans l'instantané ${snapshot}"
restic restore "$snapshot" --target "$target" --include /homeassistant
if [ ! -f "${target}/homeassistant/configuration.yaml" ]; then
  log "cet instantané ne contient pas la configuration de Home Assistant"
  exit 1
fi
log "configuration extraite dans ${target}/homeassistant : la remettre à sa place (docs/runbooks/restaurer.md)"
