#!/usr/bin/env bash
# ──────────────────────────────────────────────────────────────────────────
# Sauvegarde de SYLAS.  Usage : backup.sh [nightly|manual]
#
# 1. pg_dump de la base (format « custom », non compressé : restic compresse
#    et déduplique bien mieux un dump brut) dans /backups/local ;
#    lot 3 : aussi la base de Paperless-ngx si elle existe (profil « documents ») ;
# 2. vérification que les dumps se relisent (pg_restore --list) ;
# 3. envoi chiffré vers le dépôt restic (Storage Box Hetzner, SFTP port 23),
#    avec les fichiers de Paperless (/paperless/media), les budgets d'Actual
#    (/actual, lot 4) et la photothèque d'Immich (/immich/library, lot 6, avec
#    les dumps de sa base qu'Immich y écrit lui-même ; sans les vignettes ni
#    les vidéos réencodées, qu'Immich refait) et la configuration de Home
#    Assistant (/homeassistant, lot 9, sans son historique) s'il y en a ;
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

# Lot 3 : Paperless-ngx garde sa base dans le même PostgreSQL (base « paperless »).
paths=("$dump")
if [ "$(psql -X -qAt -c "SELECT count(*) FROM pg_database WHERE datname = 'paperless'")" = "1" ]; then
  step="dump de la base de Paperless"
  paperless_dump="${LOCAL_DIR}/paperless-${stamp}.dump"
  pg_dump --dbname=paperless --format=custom --compress=0 --file="${paperless_dump}.partiel"
  mv "${paperless_dump}.partiel" "$paperless_dump"
  pg_restore --list "$paperless_dump" > /dev/null
  paths+=("$paperless_dump")
  log "dump de Paperless écrit : ${paperless_dump} ($(stat -c %s "$paperless_dump") octets)"
fi
# Fichiers de Paperless (originaux et archives PDF) : montés en lecture seule.
if [ -d /paperless/media ] && [ -n "$(ls -A /paperless/media 2> /dev/null)" ]; then
  paths+=(/paperless/media)
fi
# Lot 4 : Actual Budget (comptes du serveur et budgets), monté en lecture seule.
if [ -d /actual ] && [ -n "$(ls -A /actual 2> /dev/null)" ]; then
  paths+=(/actual)
fi
# Lot 6 : photothèque d'Immich (originaux, profils et dumps de sa base dans backups/).
excludes=()
if [ "${BACKUP_IMMICH:-1}" != "0" ] && [ -d /immich/library ] && [ -n "$(ls -A /immich/library 2> /dev/null)" ]; then
  paths+=(/immich/library)
  excludes+=(--exclude /immich/library/thumbs --exclude /immich/library/encoded-video)
fi

# Lot 9 : configuration de Home Assistant (appareils, pièces, scènes, automatisations, comptes).
# Son historique (base SQLite du « recorder », ouverte en écriture) n'est pas copié : il se refait.
if [ -d /homeassistant ] && [ -n "$(ls -A /homeassistant 2> /dev/null)" ]; then
  paths+=(/homeassistant)
  excludes+=(--exclude '/homeassistant/home-assistant_v2.db*' --exclude /homeassistant/tts --exclude /homeassistant/backups)
fi

step="envoi vers restic"
ensure_restic_repository
# Chemins supplémentaires à sauvegarder (lots futurs : documents…), séparés par des espaces.
# shellcheck disable=SC2086
summary="$(restic backup --json --host sylas --tag "$RESTIC_TAG" --tag "$kind" "${excludes[@]}" "${paths[@]}" ${BACKUP_EXTRA_PATHS:-} | jq -c 'select(.message_type == "summary")')"
snapshot="$(jq -r '.snapshot_id // empty' <<< "$summary")"
[ -n "$snapshot" ]
log "instantané restic : ${snapshot}"

step="ménage des dumps locaux"
find "$LOCAL_DIR" -maxdepth 1 \( -name 'sylas-*.dump' -o -name 'paperless-*.dump' \) -mtime +"${BACKUP_KEEP_LOCAL_DAYS:-7}" -print -delete

if [ "$(date +%u)" = "7" ]; then
  step="rétention restic"
  restic forget --host sylas --tag "$RESTIC_TAG" --keep-daily 7 --keep-weekly 8 --keep-monthly 24 --keep-yearly 10 --prune
fi

step="fin du suivi"
trap - ERR
saved() { local p; for p in "${paths[@]}"; do [ "$p" = "$1" ] && return 0; done; return 1; }
extra=""
if [ -n "${paperless_dump:-}" ] || saved /paperless/media; then extra=" + Paperless"; fi
if saved /actual; then extra="${extra} + Actual"; fi
if saved /immich/library; then extra="${extra} + Immich"; fi
if saved /homeassistant; then extra="${extra} + Home Assistant"; fi
run_finish "$run_id" ok "$snapshot" "$size" "dump de ${size} octets${extra}, instantané ${snapshot:0:8}"
log "sauvegarde réussie"
