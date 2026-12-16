#!/usr/bin/env bash
# ──────────────────────────────────────────────────────────────────────────
# Mettre SYLAS à jour en une commande, sur le Mac comme sur le serveur :
#
#   ~/SYLAS/app/deploy/mettre-a-jour.sh
#
# Récupère ce qui a été fusionné sur GitHub, reconstruit les images, redémarre.
# Les migrations de la base s'appliquent seules au démarrage (service migrate) ;
# web et worker ne repartent que si elles réussissent. Rien ne se fait tout
# seul la nuit, exprès : une fusion ratée ne doit pas s'installer sans toi.
# Voir docs/runbooks/mises-a-jour.md.
# ──────────────────────────────────────────────────────────────────────────
set -euo pipefail

deploy_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$deploy_dir/.."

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

# Une modification faite à la main dans le code serait écrasée ou bloquerait la mise à jour : on s'arrête.
if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  echo "Des fichiers du code ont été modifiés sur cette machine :" >&2
  git status --short --untracked-files=no >&2
  echo "Les mettre de côté (git stash) ou les annuler (git checkout -- .), puis relancer." >&2
  exit 1
fi

# Seule la branche main est déployée (un clone fait depuis un paquet n'a pas toujours de branche suivie).
branch="$(git rev-parse --abbrev-ref HEAD)"
if [ "$branch" != "main" ]; then
  echo "Le code est sur « $branch », pas sur main : « git checkout main », puis relancer." >&2
  exit 1
fi
before="$(git rev-parse --short HEAD)"
git pull --ff-only origin main
after="$(git rev-parse --short HEAD)"
if [ "$before" = "$after" ] && [ "${1:-}" != "--forcer" ]; then
  echo "Déjà à jour ($after). Pour reconstruire quand même : mettre-a-jour.sh --forcer"
  exit 0
fi
echo "Mise à jour : $before → $after"
git log --oneline -20 "$before..$after"

cd "$deploy_dir"
export SYLAS_VERSION="$after"
docker compose pull --ignore-buildable --quiet
docker compose build
docker compose up -d
docker compose ps
echo
echo "Journal des migrations :"
docker compose logs --no-color --tail=20 migrate
echo
echo "Terminé. En cas de souci, revenir à la version d'avant :"
echo "  git checkout $before && docker compose build && docker compose up -d"
echo "(une migration déjà appliquée ne se défait pas : voir docs/runbooks/restaurer.md), puis « git checkout main » une fois réparé."
