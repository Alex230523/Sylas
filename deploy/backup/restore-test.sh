#!/usr/bin/env bash
# ──────────────────────────────────────────────────────────────────────────
# Test de restauration AUTOMATIQUE (le 1er du mois, et à la demande) :
#   docker compose run --rm backup restore-test.sh
#
# Une sauvegarde n'existe que si on sait la restaurer. Ce script :
# 1. vérifie l'intégrité du dépôt restic (échantillon de 5 % des données) ;
# 2. récupère les derniers dumps depuis restic (pas la copie locale : c'est la
#    voie de secours qu'on teste) ;
# 3. le restaure dans un PostgreSQL JETABLE démarré dans /tmp (la base de
#    production n'est jamais touchée) ;
# 4. contrôle le résultat (repère du socle, migrations, tables principales) ;
#    lot 3 : restaure aussi la base de Paperless-ngx si l'instantané en a une,
#    et compte ses fichiers sans les télécharger ;
#    lot 4 : contrôle l'intégrité des bases d'Actual Budget (petites, restaurées) ;
# 5. enregistre le résultat dans backup_runs (kind = restore_test).
# ──────────────────────────────────────────────────────────────────────────
# shellcheck source=lib.sh
. /usr/local/bin/lib.sh

step="ouverture du suivi"
run_id="$(run_start restore_test)"
work="$(mktemp -d /tmp/test-restauration.XXXXXX)"
# Le PostgreSQL jetable tourne sous l'utilisateur postgres : son dossier lui appartient.
chmod 755 "$work"
pgroot="${work}/pg"
pgdata="${pgroot}/data"
socket="${pgroot}/socket"

cleanup() {
  if [ -f "${pgdata}/postmaster.pid" ]; then
    gosu postgres pg_ctl -D "$pgdata" -m immediate stop > /dev/null 2>&1 || true
  fi
  rm -rf "$work"
}
fail() {
  log "ÉCHEC pendant : ${step}"
  run_finish "$run_id" error "" "" "échec pendant : ${step}" || true
}
trap cleanup EXIT
trap fail ERR

log "début du test de restauration (suivi n° ${run_id})"

step="intégrité du dépôt restic"
restic check --read-data-subset=5%

step="récupération du dernier dump"
snapshot="$(restic snapshots --json --host sylas --tag "$RESTIC_TAG" --latest 1 | jq -r 'max_by(.time) | .id // empty')"
if [ -z "$snapshot" ]; then log "aucun instantané restic"; false; fi
# Les dumps et Actual (quelques Mo) : les fichiers de Paperless sont comptés plus bas sans être téléchargés.
restic restore "$snapshot" --target "${work}/restic" --include '/backups/local/*.dump' --include /actual
dump="$(find "${work}/restic" -name 'sylas-*.dump' -type f | sort | tail -n 1)"
if [ -z "$dump" ]; then log "aucun dump dans l'instantané"; false; fi
log "dump restauré depuis l'instantané ${snapshot:0:8} : $(basename "$dump")"

step="démarrage d'un PostgreSQL jetable"
install -d -o postgres -g postgres -m 700 "$pgroot" "$socket"
gosu postgres initdb -D "$pgdata" -U sylas --auth=trust \
  --encoding=UTF8 --locale-provider=builtin --builtin-locale=C.UTF-8 > /dev/null
gosu postgres pg_ctl -D "$pgdata" -w -l "${pgroot}/postgres.log" \
  -o "-c listen_addresses='' -c unix_socket_directories='${socket}'" start > /dev/null

step="restauration du dump"
# Le rôle de lecture des proches (lot 16) vit dans le serveur, pas dans le dump.
psql -X -v ON_ERROR_STOP=1 -q --host="$socket" --username=sylas --dbname=postgres <<'SQL'
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sylas_member') THEN CREATE ROLE sylas_member NOLOGIN NOINHERIT; END IF; END $$;
SQL
pg_restore --host="$socket" --username=sylas --dbname=postgres --create --exit-on-error --no-owner "$dump"

step="contrôles du contenu restauré"
query() { psql -X -qAt -v ON_ERROR_STOP=1 --host="$socket" --username=sylas --dbname=sylas -c "$1"; }
foundation="$(query "SELECT value FROM platform_metadata WHERE key = 'foundation'")"
[ "$foundation" = "lot-00" ]
migrations="$(query "SELECT count(*) FROM schema_migrations")"
[ "$migrations" -ge 7 ]
items="$(query "SELECT count(*) FROM items")"
events="$(query "SELECT count(*) FROM events")"
audit="$(query "SELECT count(*) FROM audit_log")"
owners="$(query 'SELECT count(*) FROM "user"')"
# La recherche en français doit fonctionner dans la base restaurée (extensions et configuration).
[ "$(query "SELECT to_tsvector('sylas_fr', 'Réunions') @@ websearch_to_tsquery('sylas_fr', 'reunion')")" = "t" ]

# Lot 3 : base de Paperless-ngx, si l'instantané en contient une.
paperless_note=""
paperless_dump="$(find "${work}/restic" -name 'paperless-*.dump' -type f | sort | tail -n 1)"
if [ -n "$paperless_dump" ]; then
  step="restauration de la base de Paperless"
  pg_restore --host="$socket" --username=sylas --dbname=postgres --create --exit-on-error --no-owner "$paperless_dump"
  tables="$(psql -X -qAt -v ON_ERROR_STOP=1 --host="$socket" --username=sylas --dbname=paperless -c "SELECT count(*) FROM pg_tables WHERE schemaname = 'public'")"
  # Fichiers de Paperless présents dans l'instantané (lecture de son index : rien n'est téléchargé).
  files="$(restic ls --json --recursive "$snapshot" /paperless/media | jq -n '[inputs | select(.type? == "file")] | length')" || files="?"
  paperless_note=", Paperless : ${tables} table(s), ${files} fichier(s)"
fi

# Lot 4 : Actual Budget (comptes du serveur, budgets et leur historique de synchro), s'il est dans l'instantané.
actual_note=""
if [ -d "${work}/restic/actual" ]; then
  step="contrôle des bases d'Actual"
  bases=0
  while IFS= read -r -d '' base; do
    [ "$(sqlite3 -readonly "$base" 'PRAGMA integrity_check')" = "ok" ]
    bases=$((bases + 1))
  done < <(find "${work}/restic/actual" -name '*.sqlite' -type f -print0)
  budgets="$(find "${work}/restic/actual" -name 'file-*.blob' -type f | wc -l)"
  actual_note=", Actual : ${bases} base(s) intègre(s), ${budgets} budget(s)"
fi

step="fin du suivi"
trap - ERR
message="instantané ${snapshot:0:8} : ${migrations} migrations, ${items} éléments, ${events} événements, ${audit} entrées d'audit, ${owners} compte${paperless_note}${actual_note}"
run_finish "$run_id" ok "$snapshot" "$(stat -c %s "$dump")" "$message"
log "test de restauration réussi — ${message}"
