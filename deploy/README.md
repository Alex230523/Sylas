# `deploy` — SYLAS sur le NAS

Tout ce qu'il faut pour faire tourner SYLAS avec Docker Compose, joignable **uniquement** par Tailscale, sur l'un des trois hôtes de l'[ADR 0043](../docs/decisions/0043-profils-de-deploiement.md) : le Mac d'Alex ([installer-sur-le-mac.md](../docs/runbooks/installer-sur-le-mac.md)), un serveur Hetzner ([installer-sur-un-serveur.md](../docs/runbooks/installer-sur-un-serveur.md)) ou le NAS UGREEN ([installer-sur-le-nas.md](../docs/runbooks/installer-sur-le-nas.md)).

`compose.yaml` est la base commune ; la variable `COMPOSE_FILE` de `.env` y ajoute la surcharge de l'hôte :

| Hôte    | `COMPOSE_FILE`                         | Ce que la surcharge change                                              |
| ------- | -------------------------------------- | ----------------------------------------------------------------------- |
| NAS     | (rien)                                 | —                                                                       |
| Mac     | `compose.yaml:compose.local.yaml`      | Tailscale en espace utilisateur (Docker Desktop n'a pas `/dev/net/tun`) |
| Serveur | `compose.yaml:compose.cloud-lite.yaml` | Plafonds de mémoire par service, pour tenir dans 4 Go                   |

La sauvegarde hors site va sur la Storage Box (`sftp:`, par défaut) ou sur Google Drive (`rclone:`, secret `rclone_config`, [sauvegarde-google-drive.md](../docs/runbooks/sauvegarde-google-drive.md)).

| Fichier                 | Rôle                                                                                                                                                                                                 |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `compose.yaml`          | Les services : `db`, `migrate`, `web`, `worker`, `backup`, `tailscale`, `caddy`, `uptime-kuma` ; profils `documents` (lot 3), `finances` (lot 4) et `photos` (lot 6)                                 |
| `.env.example`          | Réglages non secrets (domaine Tailscale, Storage Box…) → copier en `.env`                                                                                                                            |
| `secrets/`              | **Jamais dans Git.** Un fichier par secret, créé par `generate-keys` ([cles-et-secrets](../docs/runbooks/cles-et-secrets.md))                                                                        |
| `Caddyfile`             | HTTPS avec le certificat `*.ts.net` de Tailscale, en-têtes, relais vers `web`, Uptime Kuma, Paperless-ngx, Actual Budget et Immich                                                                   |
| `backup/`               | Image et scripts des sauvegardes : `backup.sh`, `restore-test.sh`, `restore.sh`, `restore-paperless.sh`, `restore-actual.sh`, `restore-immich.sh`, `restore-homeassistant.sh`, planification cron    |
| `paperless/`            | `init-db.sh` : base et rôle de Paperless-ngx dans le PostgreSQL de SYLAS (lot 3)                                                                                                                     |
| `mettre-a-jour.sh`      | Mise à jour en une commande après des fusions : vérifie Docker, la place libre et le code local, récupère `main`, reconstruit, redémarre ([mises-a-jour](../docs/runbooks/mises-a-jour.md))          |
| `relancer.sh`           | Après un blocage de Docker : relance la version en service et recrée Caddy, sans rien construire ([docker-bloque](../docs/runbooks/docker-bloque.md))                                                |
| `diagnostic-version.sh` | Lecture seule : code, `main` de GitHub, images lancées, migrations, instance servie et service worker, en tableau attendu / observé ([verifier-la-version](../docs/runbooks/verifier-la-version.md)) |
| `compose.ci.yaml`       | Surcharge de la CI : pile sans Tailscale ni Caddy, dépôt restic local                                                                                                                                |
| `data/`                 | Créé au démarrage (chemin `SYLAS_DATA_PATH`) : base, sauvegardes locales, état Tailscale, Caddy, Uptime Kuma, Paperless, Actual, Immich, `carte/` (fond de carte, lot 6)                             |

## Les services

| Service       | Image                               | Rôle                                                                                                                                                          |
| ------------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `db`          | `pgvector/pgvector` (PostgreSQL 18) | La base ; UTF-8 + locale builtin ; aucun port publié                                                                                                          |
| `migrate`     | `sylas-worker` (construite)         | Applique les migrations, met les extensions à la version de l'image, puis s'arrête ; `web` et `worker` l'attendent                                            |
| `web`         | `sylas-web` (construite)            | Next.js en serveur autonome, utilisateur `node`, sans privilèges                                                                                              |
| `worker`      | `sylas-worker` (construite)         | Tâches de fond ; voit le dossier des données en lecture seule (sonde disque) ; copie de travail des budgets d'Actual en mémoire (`tmpfs` `/run/sylas-actual`) |
| `backup`      | `sylas-backup` (construite)         | cron : sauvegarde à 3 h 17, test de restauration le 1er du mois à 4 h 47                                                                                      |
| `tailscale`   | `tailscale/tailscale`               | La seule porte d'entrée ; machine `sylas` du tailnet                                                                                                          |
| `caddy`       | `caddy`                             | Dans le réseau de Tailscale : HTTPS sur `<SYLAS_DOMAIN>`, `:3001`, `:8010`, `:8020` et `:8030`                                                                |
| `uptime-kuma` | `louislam/uptime-kuma`              | Surveillance (sonde sur `/api/health`, mot-clé `"worker":"ok"`)                                                                                               |

Profil `documents` (lot 3, facultatif : `docker compose --profile documents …`) :

| Service             | Image                                 | Rôle                                                                                  |
| ------------------- | ------------------------------------- | ------------------------------------------------------------------------------------- |
| `paperless-db-init` | `pgvector/pgvector` (même que `db`)   | Crée la base et le rôle `paperless` (qui ne peut pas ouvrir celle de SYLAS), s'arrête |
| `paperless-broker`  | `valkey/valkey`                       | File de tâches de Paperless ; aucun port publié                                       |
| `paperless`         | `ghcr.io/paperless-ngx/paperless-ngx` | OCR et classement ; interface sur `https://<SYLAS_DOMAIN>:8010` par Caddy             |

Profil `finances` (lot 4, facultatif : `docker compose --profile finances …`) :

| Service  | Image                        | Rôle                                                                                                                                                                        |
| -------- | ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `actual` | `actualbudget/actual-server` | Budgets et banques (Enable Banking) ; interface sur `https://<SYLAS_DOMAIN>:8020` par Caddy ; SYLAS lui parle par `http://actual:5006` ; même version que `@actual-app/api` |

Profil `photos` (lot 6, facultatif : `docker compose --profile photos …` ; au moins 6 Go de RAM libres) :

| Service                   | Image                                         | Rôle                                                                                                                                  |
| ------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `immich-server`           | `ghcr.io/immich-app/immich-server`            | Photothèque ; interface (et app iPhone) sur `https://<SYLAS_DOMAIN>:8030` par Caddy ; SYLAS lui parle par `http://immich-server:2283` |
| `immich-machine-learning` | `ghcr.io/immich-app/immich-machine-learning`  | Visages et recherche ; même version que le serveur                                                                                    |
| `immich-redis`            | `valkey/valkey` (par empreinte)               | File de tâches d'Immich ; aucun port publié                                                                                           |
| `immich-db`               | `ghcr.io/immich-app/postgres` (par empreinte) | Base d'Immich (PostgreSQL 14 + VectorChord), à part de celle de SYLAS ; exportée chaque nuit dans `data/immich/library/backups`       |

Toutes les images tierces sont **épinglées** sur une version ; Dependabot propose les mises à jour ([mises-a-jour](../docs/runbooks/mises-a-jour.md)).

## Commandes courantes (dans ce dossier)

```bash
docker compose up -d --build                             # démarrer / mettre à jour
docker compose ps                                        # état
docker compose logs -f web worker                        # journaux
docker compose run --rm backup backup.sh manual          # sauvegarde maintenant
docker compose run --rm backup restore-test.sh           # test de restauration maintenant
docker compose run --rm worker npm run owner:status      # état du compte
docker compose --profile documents up -d                 # Paperless-ngx (lot 3)
docker compose --profile finances up -d                  # Actual Budget (lot 4)
docker compose --profile photos up -d                    # Immich (lot 6)
```

Restaurer : [restaurer.md](../docs/runbooks/restaurer.md) (Paperless, Actual et Immich compris). Changer d'hôte : [changer-d-hote.md](../docs/runbooks/changer-d-hote.md). Installer Paperless : [installer-paperless.md](../docs/runbooks/installer-paperless.md). Installer Actual Budget : [installer-actual-budget.md](../docs/runbooks/installer-actual-budget.md). Installer Immich : [installer-immich.md](../docs/runbooks/installer-immich.md). Poser la carte : [carte-sur-le-nas.md](../docs/runbooks/carte-sur-le-nas.md).

## Sécurité du déploiement

- Aucun port publié : seul Caddy écoute, et seulement dans le réseau de Tailscale.
- Secrets montés en lecture seule dans `/run/secrets`, lus via `NOM_FILE` ; jamais dans les variables d'environnement ni les images.
- `web`, `worker`, `migrate` : utilisateur non privilégié, `cap_drop: ALL`, `no-new-privileges`.
- La CI construit les trois images, démarre la pile, fait une sauvegarde et un test de restauration à chaque pull request.
