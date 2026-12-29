# 2026-12-29 — A — Relancer SYLAS sans risque après un blocage de Docker

Panne du 29/12 chez Alex : Docker Desktop figé, puis Caddy muet après le redémarrage, puis le site relancé par erreur sur une vieille image (`docker compose up` sans `SYLAS_VERSION` prend l'étiquette `local`).

## Ce qui change

- `deploy/compose.yaml` : Caddy redémarre quand compose redémarre ou recrée Tailscale (`depends_on … restart: true`).
- `deploy/mettre-a-jour.sh` : après une mise à jour réussie, les images `sylas-web` et `sylas-worker` de la nouvelle version reçoivent aussi l'étiquette `local`. Une relance sans numéro de version repart donc sur la dernière version déployée.
- `deploy/relancer.sh` (nouveau) : retrouve la version en service, relance, recrée Caddy, vérifie qu'il répond.
- `docs/runbooks/docker-bloque.md` (nouveau) : la marche à suivre.

## Vérifié, pas vérifié

- Vérifié : `docker compose config` accepte le fichier et montre `restart: true` ; syntaxe des deux scripts ; tests `deploy-images` et `deploy-profiles`.
- **Pas vérifié** : `relancer.sh` et l'étiquette `local` n'ont pas tourné sur une vraie installation (pas de SYLAS en service dans la session). À essayer une fois sur le Mac, SYLAS en marche : le script doit afficher la version en cours et « SYLAS répond de nouveau ».

## Reste à faire

- `restart: true` ne couvre pas un redémarrage de Docker lui-même : il faut encore lancer `relancer.sh`. Un gardien `launchd` sur le Mac pourrait le faire seul ; à décider avec Alex.
- L'étiquette `local` n'existe qu'après la prochaine mise à jour faite avec le nouveau script.
