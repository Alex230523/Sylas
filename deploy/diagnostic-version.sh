#!/usr/bin/env bash
# ──────────────────────────────────────────────────────────────────────────
# Quelle version de SYLAS tourne vraiment ? Diagnostic en LECTURE SEULE.
#
#   ~/SYLAS/app/deploy/diagnostic-version.sh
#
# Compare, sans rien changer : le code de cette machine, le main de GitHub,
# l'image web et le worker réellement lancés, les migrations de la base (leurs
# noms seulement), la version servie par l'instance Tailscale et son service
# worker. Relève l'état des modules et la présence de budgets, jamais leur
# contenu.
#
# Ce script ne redémarre, ne construit, ne télécharge, ne purge et n'écrit
# rien : pas de git fetch (git ls-remote lit sans rien enregistrer), pas de
# docker compose up, et la base est lue dans une transaction en lecture seule.
# Il ne lit aucun secret : de deploy/.env, seule la ligne SYLAS_DOMAIN.
# tests/unit/diagnostic-version.test.ts vérifie ces interdits.
# Voir docs/runbooks/verifier-la-version.md.
# ──────────────────────────────────────────────────────────────────────────
set -uo pipefail

deploy_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo_dir="$(cd "$deploy_dir/.." && pwd)"
cd "$repo_dir"

if ! command -v docker > /dev/null && [ -x "$HOME/.docker/bin/docker" ]; then
  export PATH="$HOME/.docker/bin:$PATH"
fi

gaps=0
unknowns=0
row() { # partie, attendu, observé, verdict (ok | ecart | inconnu)
  local verdict="$4"
  case "$verdict" in
    ok) verdict="conforme" ;;
    ecart) verdict="ÉCART"; gaps=$((gaps + 1)) ;;
    *) verdict="inconnu"; unknowns=$((unknowns + 1)) ;;
  esac
  line "$1" "$2" "$3" "$verdict"
}
# printf compte les octets : un accent décalerait les colonnes. ${#…} compte les caractères (Terminal en UTF-8).
pad() { local text="$1" width="$2"; printf '%s' "$text"; while [ "${#text}" -lt "$width" ]; do text="$text "; printf ' '; done; }
line() { pad "$1" 30; printf ' | '; pad "$2" 34; printf ' | '; pad "$3" 34; printf ' | %s\n' "$4"; }
# Deux commits courts identiques à la longueur près (git peut allonger l'abréviation entre deux mises à jour).
same_sha() { [ -n "$1" ] && [ -n "$2" ] && { [ "${1#"$2"}" != "$1" ] || [ "${2#"$1"}" != "$2" ]; }; }
sha256() { if command -v shasum > /dev/null; then shasum -a 256 | cut -c1-12; else sha256sum | cut -c1-12; fi; }

echo "SYLAS — version servie ($(date '+%d/%m/%Y %H:%M'))"
echo
line "Partie" "Attendu" "Observé" "Verdict"
line "------------------------------" "----------------------------------" "----------------------------------" "--------"

# ── 1. Code de cette machine et main de GitHub ───────────────────────────
branch="$(git rev-parse --abbrev-ref HEAD 2> /dev/null || echo '?')"
local_sha="$(git rev-parse --short HEAD 2> /dev/null || echo '')"
changed="$(git status --porcelain --untracked-files=no 2> /dev/null | wc -l | tr -d ' ')"
row "Branche de cette machine" "main" "$branch" "$([ "$branch" = main ] && echo ok || echo ecart)"
row "Fichiers modifiés à la main" "0" "$changed" "$([ "$changed" = 0 ] && echo ok || echo ecart)"

remote_full="$(git ls-remote origin refs/heads/main 2> /dev/null | cut -f1)"
if [ -z "$remote_full" ]; then
  row "Code ↔ main de GitHub" "identiques" "GitHub injoignable" inconnu
else
  remote_sha="$(git rev-parse --short "$remote_full" 2> /dev/null || echo "${remote_full:0:7}")"
  if [ "$(git rev-parse HEAD)" = "$remote_full" ]; then
    row "Code ↔ main de GitHub" "$remote_sha" "$local_sha" ok
  elif git cat-file -e "$remote_full^{commit}" 2> /dev/null; then
    behind="$(git rev-list --count "HEAD..$remote_full")"
    row "Code ↔ main de GitHub" "$remote_sha" "$local_sha ($behind commit(s) de retard)" ecart
  else
    # Le commit de GitHub n'est pas encore sur cette machine : en retard, sans pouvoir compter.
    row "Code ↔ main de GitHub" "$remote_sha" "$local_sha (en retard)" ecart
  fi
fi

# ── 2. Ce que Docker fait réellement tourner ─────────────────────────────
docker_ok=0
if command -v docker > /dev/null && docker info > /dev/null 2>&1 && [ -f "$deploy_dir/.env" ]; then
  docker_ok=1
fi
psql_ro() { # une requête, dans une transaction en lecture seule
  (cd "$deploy_dir" && docker compose exec -T -e PGOPTIONS='-c default_transaction_read_only=on' db \
    psql -U sylas -d sylas -XAtq -v ON_ERROR_STOP=1 -c "$1") 2> /dev/null
}

if [ "$docker_ok" = 0 ]; then
  row "Image web lancée" "$local_sha" "Docker inaccessible" inconnu
  row "Worker lancé" "$local_sha" "Docker inaccessible" inconnu
  row "Migrations de la base" "$(ls db/migrations | grep -c '\.sql$')" "Docker inaccessible" inconnu
else
  services="$(cd "$deploy_dir" && docker compose ps --format '{{.Service}} {{.Image}} {{.State}}' 2> /dev/null)"
  web_image="$(echo "$services" | awk '$1 == "web" { print $2 }')"
  web_state="$(echo "$services" | awk '$1 == "web" { print $3 }')"
  worker_image="$(echo "$services" | awk '$1 == "worker" { print $2 }')"
  if [ -z "$web_image" ]; then
    row "Image web lancée" "$local_sha" "aucun conteneur web" ecart
  else
    web_tag="${web_image##*:}"
    created="$(docker image inspect --format '{{.Created}}' "$web_image" 2> /dev/null | cut -c1-16 | tr T ' ')"
    row "Image web lancée" "$local_sha" "$web_tag ($web_state, construite $created)" \
      "$(same_sha "$web_tag" "$local_sha" && [ "$web_state" = running ] && echo ok || echo ecart)"
  fi
  if [ -z "$worker_image" ]; then
    row "Worker lancé" "$local_sha" "aucun conteneur worker" ecart
  else
    worker_tag="${worker_image##*:}"
    row "Worker lancé" "$local_sha" "$worker_tag" "$(same_sha "$worker_tag" "$local_sha" && echo ok || echo ecart)"
  fi
  beating="$(psql_ro "SELECT string_agg(DISTINCT coalesce(version, '?'), ', ') FROM worker_heartbeats WHERE beat_at > now() - interval '5 minutes'")"
  row "Worker qui bat (5 min)" "$local_sha" "${beating:-aucun}" \
    "$(same_sha "$beating" "$local_sha" && echo ok || echo ecart)"

  # Migrations : les NOMS seulement, comparés aux fichiers du code de cette machine.
  applied="$(psql_ro "SELECT name FROM schema_migrations ORDER BY name")"
  if [ -z "$applied" ]; then
    row "Migrations de la base" "$(ls db/migrations | grep -c '\.sql$')" "base illisible" inconnu
  else
    expected="$(ls db/migrations | grep '\.sql$' | sort)"
    pending="$(comm -23 <(echo "$expected") <(echo "$applied") | sed 's/\.sql$//' | tr '\n' ' ')"
    unknown="$(comm -13 <(echo "$expected") <(echo "$applied") | sed 's/\.sql$//' | tr '\n' ' ')"
    observed="$(echo "$applied" | wc -l | tr -d ' '), dernière $(echo "$applied" | tail -1 | cut -d_ -f1)"
    row "Migrations de la base" "$(echo "$expected" | wc -l | tr -d ' '), dernière $(echo "$expected" | tail -1 | cut -d_ -f1)" \
      "$observed" "$([ -z "$pending$unknown" ] && echo ok || echo ecart)"
    [ -n "$pending" ] && echo "    en attente : $pending"
    [ -n "$unknown" ] && echo "    inconnues du code (base plus récente que le code) : $unknown"
    recent_missing="$(comm -23 <(echo "$expected" | awk '$0 >= "0049"') <(echo "$applied") | cut -d_ -f1 | tr '\n' ' ')"
    row "Migrations 0049 et suivantes" "toutes appliquées" "${recent_missing:+manquantes : }${recent_missing:-toutes appliquées}" \
      "$([ -z "$recent_missing" ] && echo ok || echo ecart)"
  fi

  disabled="$(psql_ro "SELECT string_agg(module_id, ', ' ORDER BY module_id) FROM module_settings WHERE NOT enabled")"
  row "Modules coupés" "choix d'Alex" "${disabled:-aucun}" ok
  budgets="$(psql_ro "SELECT CASE WHEN EXISTS (SELECT 1 FROM finance_budgets) THEN 'présents' ELSE 'aucun' END")"
  row "Budgets (finances)" "présents si saisis" "${budgets:-illisible}" "$([ "$budgets" = présents ] && echo ok || echo inconnu)"
fi

# ── 3. Ce que sert l'instance Tailscale (et un éventuel serveur de développement) ──
domain="$(grep -E '^SYLAS_DOMAIN=' "$deploy_dir/.env" 2> /dev/null | tail -1 | cut -d= -f2- | tr -d '"'"'"' ')"
if [ -z "$domain" ]; then
  row "Instance Tailscale" "répond" "SYLAS_DOMAIN inconnu" inconnu
else
  health="$(curl -s --max-time 8 -o /dev/null -w '%{http_code}' "https://$domain/api/health")"
  row "Instance Tailscale ($domain)" "200" "${health:-injoignable}" "$([ "$health" = 200 ] && echo ok || echo ecart)"
  served_sw="$(curl -s --max-time 8 "https://$domain/sw.js" | sha256)"
  local_sw="$(sha256 < public/sw.js)"
  row "Service worker servi" "$local_sw" "${served_sw:-injoignable}" \
    "$([ "$served_sw" = "$local_sw" ] && echo ok || echo ecart)"
fi
dev="$(curl -s --max-time 3 -o /dev/null -w '%{http_code}' http://localhost:3000/api/health)"
# Le serveur de développement (npm run dev) n'est pas l'instance servie : on le signale pour ne pas les confondre.
row "Serveur de développement :3000" "arrêté ou distinct" "$([ "$dev" = 000 ] && echo arrêté || echo "répond ($dev)")" ok

# ── Bilan ─────────────────────────────────────────────────────────────────
echo
if [ "$gaps" = 0 ]; then
  echo "Aucun écart constaté ($unknowns point(s) inconnu(s))."
else
  echo "$gaps écart(s), $unknowns point(s) inconnu(s). Pour aligner, sur cette machine :"
  echo "  ~/SYLAS/app/deploy/mettre-a-jour.sh"
  echo "Pour revenir ensuite à la version actuelle ($local_sha) si besoin :"
  echo "  git checkout $local_sha && (cd deploy && docker compose build && docker compose up -d)"
  echo "  (une migration appliquée ne se défait pas : docs/runbooks/restaurer.md), puis « git checkout main »."
fi
echo "Puis ouvrir Réglages › Système dans Safari, en navigation privée et dans l'application installée."
