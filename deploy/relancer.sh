#!/usr/bin/env bash
# ──────────────────────────────────────────────────────────────────────────
# Relancer SYLAS après un blocage de Docker ou un redémarrage de la machine,
# SANS changer de version :
#
#   ~/Sylas/app/deploy/relancer.sh
#
# Il retrouve la version en service (celle du worker, sinon celle du code),
# redémarre ce qui est arrêté sur cette version, puis recrée Caddy : après un
# redémarrage de Docker, Caddy peut rester accroché à l'ancien réseau de
# Tailscale, et SYLAS ne répond plus alors que tout semble tourner.
# Il ne construit rien, ne migre rien de nouveau, ne touche pas aux données.
# Voir docs/runbooks/docker-bloque.md.
# ──────────────────────────────────────────────────────────────────────────
set -euo pipefail

deploy_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo_dir="$(cd "$deploy_dir/.." && pwd)"
cd "$deploy_dir"

if ! docker info > /dev/null 2>&1; then
  echo "Docker ne répond pas. Ouvre Docker Desktop (ou redémarre la machine), attends deux minutes, puis relance ce script." >&2
  exit 1
fi

# La version en service : l'étiquette de l'image du worker (un « up » partiel ne le recrée pas).
image="$(docker compose ps -a --format '{{.Image}}' worker 2> /dev/null | head -n 1)"
version="${image##*:}"
if [ -z "$version" ] || [ "$version" = "local" ] || [ "$version" = "$image" ]; then
  version="$(git -C "$repo_dir" describe --always)"
fi
if ! docker image inspect "sylas-web:$version" > /dev/null 2>&1; then
  echo "L'image sylas-web:$version n'est pas sur cette machine : rien n'a été relancé." >&2
  echo "Versions présentes :" >&2
  docker image ls --format '  {{.Tag}}  ({{.CreatedSince}})' sylas-web >&2
  echo "Relance avec la bonne : SYLAS_VERSION=<version> docker compose up -d --no-build" >&2
  exit 1
fi

echo "Version relancée : $version"
export SYLAS_VERSION="$version"
docker compose up -d --no-build
# --no-deps : on ne recrée que Caddy, pas le site ni Tailscale.
docker compose up -d --no-build --no-deps --force-recreate caddy

# Caddy répond-il dans le réseau de Tailscale ? Six essais, cinq secondes d'écart.
ok=0
for _ in 1 2 3 4 5 6; do
  if docker compose exec -T tailscale nc -z 127.0.0.1 443 > /dev/null 2>&1; then
    ok=1
    break
  fi
  sleep 5
done
echo
docker compose ps
echo
if [ "$ok" = 1 ]; then
  echo "SYLAS répond de nouveau (version $version). Recharge la page."
else
  echo "Caddy ne répond toujours pas dans le réseau de Tailscale. Journaux :" >&2
  docker compose logs --no-color --tail=20 caddy tailscale >&2
  exit 1
fi
