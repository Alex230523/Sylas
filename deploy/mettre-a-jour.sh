#!/usr/bin/env bash
# ──────────────────────────────────────────────────────────────────────────
# Mettre SYLAS à jour en une commande, sur le Mac comme sur le serveur :
#
#   ~/Sylas/app/deploy/mettre-a-jour.sh            # demande confirmation
#   ~/Sylas/app/deploy/mettre-a-jour.sh --oui      # sans question (déjà relu)
#   ~/Sylas/app/deploy/mettre-a-jour.sh --forcer   # reconstruire même à jour
#   ~/Sylas/app/deploy/mettre-a-jour.sh --sauver-copie-locale
#
# Avant de toucher à quoi que ce soit, il regarde ce qui va changer : les
# commits, les migrations nouvelles, et refuse une migration de main modifiée,
# renommée ou supprimée (ADR 0054). Il sauvegarde la base avant de migrer, puis
# reconstruit, redémarre et vérifie que les migrations ont réussi. Rien ne se
# fait tout seul la nuit, exprès : une fusion ratée ne doit pas s'installer sans
# toi. Il ne supprime et ne met de côté aucune modification locale.
# Voir docs/runbooks/mises-a-jour.md.
# ──────────────────────────────────────────────────────────────────────────
set -euo pipefail

deploy_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo_dir="$(cd "$deploy_dir/.." && pwd)"
cd "$repo_dir"

yes=0 force=0 save=0
for arg in "$@"; do
  case "$arg" in
    --oui) yes=1 ;;
    --forcer) force=1 ;;
    --sauver-copie-locale) save=1 ;;
    *) echo "Option inconnue : $arg (--oui, --forcer, --sauver-copie-locale)" >&2; exit 2 ;;
  esac
done

# Fichiers qui ne quittent jamais la machine, même dans une copie de sauvegarde du code.
never=(':!deploy/data' ':!deploy/secrets' ':!deploy/.env' ':!*.dump' ':!*.tar.gz')

# ── Copie de la copie locale : un fichier daté, hors du dépôt, rien d'effacé ──
if [ "$save" = 1 ]; then
  stamp="$(date +%Y%m%d-%H%M%S)"
  target="$(cd "$repo_dir/.." && pwd)/copies-locales/$stamp"
  mkdir -p "$target"
  chmod 700 "$(dirname "$target")" "$target"
  git rev-parse HEAD > "$target/version.txt"
  git status --short -- . "${never[@]}" > "$target/etat.txt"
  git diff --binary HEAD -- . "${never[@]}" > "$target/modifications.patch"
  git ls-files --others --exclude-standard -z -- . "${never[@]}" > "$target/non-suivis.liste"
  if [ -s "$target/non-suivis.liste" ]; then
    tar --null -T "$target/non-suivis.liste" -cf "$target/non-suivis.tar"
    tar -tf "$target/non-suivis.tar" > /dev/null
  fi
  echo "Copie locale enregistrée dans $target :"
  echo "  modifications.patch ($(wc -l < "$target/modifications.patch" | tr -d ' ') lignes), non-suivis.tar ($(tr -cd '\0' < "$target/non-suivis.liste" | wc -c | tr -d ' ') fichiers)"
  echo "Rien n'a été modifié dans $repo_dir. Pour réaligner le code sur main, voir docs/runbooks/mises-a-jour.md"
  echo "(« Le code a été modifié sur la machine ») : c'est une décision à prendre, pas un geste automatique."
  exit 0
fi

# Docker Desktop range sa commande ici ; un Terminal ouvert avant son installation ne la trouve pas.
if ! command -v docker > /dev/null && [ -x "$HOME/.docker/bin/docker" ]; then
  export PATH="$HOME/.docker/bin:$PATH"
fi
command -v docker > /dev/null || { echo "Docker introuvable : ouvre Docker Desktop, puis relance." >&2; exit 1; }
docker info > /dev/null 2>&1 || { echo "Docker ne répond pas : ouvre Docker Desktop et attends la baleine fixe." >&2; exit 1; }

# Un disque plein fait échouer la construction avec « read-only file system », qui ne dit pas pourquoi.
free_gb=$(df -Pk . | awk 'NR == 2 { print int($4 / 1048576) }')
if [ "$free_gb" -lt 10 ]; then
  echo "Il reste ${free_gb} Go sur le disque : en libérer (au moins 10 Go) avant de reconstruire." >&2
  exit 1
fi

# Seule la branche main est déployée (un clone fait depuis un paquet n'a pas toujours de branche suivie).
branch="$(git rev-parse --abbrev-ref HEAD)"
if [ "$branch" != "main" ]; then
  echo "Le code est sur « $branch », pas sur main : « git checkout main », puis relancer." >&2
  exit 1
fi

git fetch --quiet origin main
before="$(git rev-parse --short HEAD)"
after="$(git rev-parse --short origin/main)"

# Une modification faite à la main dans le code serait écrasée ou bloquerait la mise à jour : on s'arrête,
# sans rien effacer ni mettre de côté. Un fichier non suivi que main apporte bloquerait aussi la fusion.
modified="$(git status --porcelain --untracked-files=no)"
untracked_in_main="$(comm -12 <(git ls-files --others --exclude-standard -- . "${never[@]}" | sort) <(git ls-tree -r --name-only origin/main | sort))"
if [ -n "$modified" ] || [ -n "$untracked_in_main" ]; then
  echo "Le code a été modifié sur cette machine : la mise à jour ne peut pas se faire sans risquer de le perdre." >&2
  [ -n "$modified" ] && { echo "Fichiers modifiés :" >&2; git status --short --untracked-files=no >&2; }
  [ -n "$untracked_in_main" ] && { echo "Fichiers non suivis que main apporte aussi :" >&2; sed 's/^/  /' <<< "$untracked_in_main" >&2; }
  echo >&2
  echo "Rien n'a été touché. D'abord en garder une copie datée, hors du dépôt :" >&2
  echo "  $deploy_dir/mettre-a-jour.sh --sauver-copie-locale" >&2
  echo "puis suivre docs/runbooks/mises-a-jour.md (« Le code a été modifié sur la machine »)." >&2
  exit 1
fi

if [ "$before" = "$after" ] && [ "$force" = 0 ]; then
  echo "Déjà à jour ($after). Pour reconstruire quand même : mettre-a-jour.sh --forcer"
  exit 0
fi

# Une migration de main déjà appliquée ne change jamais (ADR 0054) : si l'une est modifiée, renommée ou
# supprimée entre les deux versions, le migrateur refuserait de démarrer. On s'arrête avant.
changed_migrations="$(git diff --name-status "$before" "$after" -- db/migrations | awk '$1 != "A"')"
if [ -n "$changed_migrations" ]; then
  echo "Des migrations existantes changent entre $before et $after :" >&2
  echo "$changed_migrations" >&2
  echo "Ne pas déployer : le signaler (une migration appliquée ne se modifie jamais)." >&2
  exit 1
fi
new_migrations="$(git diff --name-only --diff-filter=A "$before" "$after" -- db/migrations)"

cd "$deploy_dir"
db_running=0
if grep -qx db <<< "$(docker compose ps --status running --services 2> /dev/null)"; then db_running=1; fi

echo "Mise à jour : $before → $after"
git log --oneline -20 "$before..$after"
echo
if [ -n "$new_migrations" ]; then
  echo "Migrations nouvelles (appliquées au démarrage, dans une seule transaction) :"
  sed 's/^/  /' <<< "$new_migrations"
else
  echo "Aucune migration nouvelle."
fi
if [ "$db_running" = 1 ]; then
  echo "La base sera sauvegardée avant (deploy/data/backups/local/avant-mise-a-jour-…)."
else
  echo "La base ne tourne pas : pas de sauvegarde possible avant la mise à jour (celle de la nuit reste)."
fi
if git -C "$repo_dir" diff --quiet "$before" "$after" -- mac/messages; then mac_changed=0; else mac_changed=1; fi
echo

if [ "$yes" = 0 ]; then
  if [ ! -t 0 ]; then
    echo "Pas de Terminal pour confirmer : relancer avec --oui après avoir relu la liste." >&2
    exit 1
  fi
  read -r -p "Déployer cette version ? (oui/non) " answer
  [ "$answer" = "oui" ] || { echo "Rien n'a été fait."; exit 0; }
fi

if [ "$db_running" = 1 ]; then
  mkdir -p "$deploy_dir/data/backups/local"
  dump="$deploy_dir/data/backups/local/avant-mise-a-jour-$before-$(date +%Y%m%d-%H%M%S).dump"
  # Socket local du conteneur de la base : aucun mot de passe ne passe par la ligne de commande.
  docker compose exec -T db pg_dump -U sylas -d sylas --format=custom > "$dump.partiel"
  docker compose exec -T db pg_restore --list < "$dump.partiel" > /dev/null
  mv "$dump.partiel" "$dump"
  chmod 600 "$dump"
  echo "Base sauvegardée : $dump"
fi

git -C "$repo_dir" merge --ff-only --quiet origin/main
export SYLAS_VERSION="$after"
docker compose pull --ignore-buildable --quiet
docker compose build
# Si migrate échoue, « up » échoue aussi (web et worker attendent sa réussite) : on le dit au lieu de s'arrêter net.
up_failed=0
docker compose up -d || up_failed=1

# migrate s'arrête une fois fini : son code de sortie dit si la base a suivi.
migrate_exit="$(docker compose ps -a --format '{{.ExitCode}}' migrate 2> /dev/null | head -n 1)"
echo
echo "Journal des migrations :"
docker compose logs --no-color --tail=20 migrate
echo
docker compose ps

rollback() {
  if docker image inspect "sylas-web:$before" > /dev/null 2>&1; then
    echo "  cd $deploy_dir && SYLAS_VERSION=$before docker compose up -d --no-build"
    echo "  (images de $before encore présentes ; le code reste sur main, à réaligner une fois réparé)"
  else
    echo "  cd $repo_dir && git checkout $before && cd deploy && SYLAS_VERSION=$before docker compose build && SYLAS_VERSION=$before docker compose up -d"
    echo "  puis « git checkout main » une fois réparé"
  fi
  echo "  Une migration déjà appliquée ne se défait pas ; l'ancienne version ignore celles qu'elle ne connaît pas."
  [ -n "${dump:-}" ] && echo "  Revenir aussi à la base d'avant : docs/runbooks/restaurer.md, avec $dump"
  return 0
}

mkdir -p "$deploy_dir/data"
if [ "$up_failed" = 1 ] && [ "${migrate_exit:-1}" = "0" ]; then
  echo "$(date -u +%FT%TZ) $before → $after ÉCHEC du démarrage" >> "$deploy_dir/data/deploiements.log"
  echo "Les migrations sont passées mais un service n'a pas démarré (voir « docker compose ps » ci-dessus et ses journaux)." >&2
  echo "Pour revenir à la version d'avant :" >&2
  rollback >&2
  exit 1
fi
if [ "${migrate_exit:-1}" != "0" ]; then
  echo "$(date -u +%FT%TZ) $before → $after ÉCHEC des migrations (code ${migrate_exit:-?})" >> "$deploy_dir/data/deploiements.log"
  echo "Les migrations ont échoué : web et worker n'ont pas redémarré sur la nouvelle version." >&2
  echo "Pour revenir à la version d'avant :" >&2
  rollback >&2
  exit 1
fi
# L'étiquette « local » est celle que prend « docker compose up » lancé sans SYLAS_VERSION : on la pose
# sur la version qui vient de réussir, pour qu'une relance à la main ne redémarre jamais une vieille image.
docker tag "sylas-web:$after" sylas-web:local
docker tag "sylas-worker:$after" sylas-worker:local
echo "$(date -u +%FT%TZ) $before → $after" >> "$deploy_dir/data/deploiements.log"
echo "Terminé : $after. Vérifier : $deploy_dir/diagnostic-version.sh"
if [ "$mac_changed" = 1 ]; then
  echo
  echo "La relève des messages du Mac a changé. Pour l'installer (garde Trousseau et progression) :"
  echo "  /usr/bin/python3 -I $repo_dir/mac/messages/automatique/agent.py update"
fi
echo
echo "En cas de souci, revenir à la version d'avant :"
rollback
