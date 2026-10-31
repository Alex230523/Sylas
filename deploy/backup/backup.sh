#!/usr/bin/env bash
# ──────────────────────────────────────────────────────────────────────────
# Sauvegarde de SYLAS.  Usage : backup.sh [nightly|manual]
#
# 1. pg_dump de la base (format « custom », non compressé : restic compresse
#    et déduplique bien mieux un dump brut) dans /backups/local ;
# 2. vérification que le dump se relit (pg_restore --list) ;
# 3. envoi chiffré vers le dépôt restic (Storage Box Hetzner, SFTP port 23) ;
# 4. ménage : dumps locaux de plus de BACKUP_KEEP_LOCAL_DAYS jours, et le
#    dimanche, politique de rétention restic (7 jours, 8 semaines, 24 mois, 10 ans) ;
# 5. résultat enregistré dans backup_runs (vu par la santé du système).
#
# Les secrets de SYLAS (deploy/secrets) ne sont PAS sauvegardés ici : ils vivent
# dans Bitwarden (docs/runbooks/cles-et-secrets.md).
# ──────────────────────────────────────────────────────────────────────────
# shellcheck source=lib.sh
. /usr/local/bin/lib.sh

kind="${1:-nightly}"
case "$kind" in nightly | manual) ;; *) echo "Usage : backup.sh [nightly|manual]" >&2; exit 2 ;; esac

step="ouverture du suivi"
run_id="$(run_start "$kind")"
fail() {
  log "ÉCHEC pendant : ${step}"
  run_finish "$run_id" error "" "" "échec pendant : ${step}" || true
}
trap fail ERR

log "début de la sauvegarde ${kind} (suivi n° ${run_id})"
mkdir -p "$LOCAL_DIR"
stamp="$(date +%Y-%m-%dT%H%M%S)"
dump="${LOCAL_DIR}/sylas-${stamp}.dump"

step="dump PostgreSQL"
pg_dump --format=custom --compress=0 --file="${dump}.partiel"
mv "${dump}.partiel" "$dump"
size="$(stat -c %s "$dump")"
log "dump écrit : ${dump} (${size} octets)"

step="relecture du dump"
pg_restore --list "$dump" > /dev/null

step="envoi vers restic"
ensure_restic_repository
# Chemins supplémentaires à sauvegarder (lots futurs : documents…), séparés par des espaces.
# shellcheck disable=SC2086
summary="$(restic backup --json --host sylas --tag "$RESTIC_TAG" --tag "$kind" "$dump" ${BACKUP_EXTRA_PATHS:-} | jq -c 'select(.message_type == "summary")')"
snapshot="$(jq -r '.snapshot_id // empty' <<< "$summary")"
[ -n "$snapshot" ]
log "instantané restic : ${snapshot}"

step="ménage des dumps locaux"
find "$LOCAL_DIR" -maxdepth 1 -name 'sylas-*.dump' -mtime +"${BACKUP_KEEP_LOCAL_DAYS:-7}" -print -delete

if [ "$(date +%u)" = "7" ]; then
  step="rétention restic"
  restic forget --host sylas --tag "$RESTIC_TAG" --keep-daily 7 --keep-weekly 8 --keep-monthly 24 --keep-yearly 10 --prune
fi

step="fin du suivi"
trap - ERR
run_finish "$run_id" ok "$snapshot" "$size" "dump de ${size} octets, instantané ${snapshot:0:8}"
log "sauvegarde réussie"
