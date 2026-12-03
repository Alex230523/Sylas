# `deploy` — SYLAS sur le NAS

Tout ce qu'il faut pour faire tourner SYLAS sur le NAS UGREEN, avec Docker Compose, joignable **uniquement** par Tailscale. Pas à pas complet : [docs/runbooks/installer-sur-le-nas.md](../docs/runbooks/installer-sur-le-nas.md).

| Fichier           | Rôle                                                                                                                          |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `compose.yaml`    | Les services : `db`, `migrate`, `web`, `worker`, `backup`, `tailscale`, `caddy`, `uptime-kuma` ; profil `documents` (lot 3)   |
| `.env.example`    | Réglages non secrets (domaine Tailscale, Storage Box…) → copier en `.env`                                                     |
| `secrets/`        | **Jamais dans Git.** Un fichier par secret, créé par `generate-keys` ([cles-et-secrets](../docs/runbooks/cles-et-secrets.md)) |
| `Caddyfile`       | HTTPS avec le certificat `*.ts.net` de Tailscale, en-têtes, relais vers `web`, Uptime Kuma et Paperless-ngx                   |
| `backup/`         | Image et scripts des sauvegardes : `backup.sh`, `restore-test.sh`, `restore.sh`, `restore-paperless.sh`, planification cron   |
| `paperless/`      | `init-db.sh` : base et rôle de Paperless-ngx dans le PostgreSQL de SYLAS (lot 3)                                              |
| `compose.ci.yaml` | Surcharge de la CI : pile sans Tailscale ni Caddy, dépôt restic local                                                         |
| `data/`           | Créé au démarrage (chemin `SYLAS_DATA_PATH`) : base, sauvegardes locales, état Tailscale, Caddy, Uptime Kuma, Paperless       |

## Les services

| Service       | Image                               | Rôle                                                                         |
| ------------- | ----------------------------------- | ---------------------------------------------------------------------------- |
| `db`          | `pgvector/pgvector` (PostgreSQL 18) | La base ; UTF-8 + locale builtin ; aucun port publié                         |
| `migrate`     | `sylas-worker` (construite)         | Applique les migrations puis s'arrête ; `web` et `worker` l'attendent        |
| `web`         | `sylas-web` (construite)            | Next.js en serveur autonome, utilisateur `node`, sans privilèges             |
| `worker`      | `sylas-worker` (construite)         | Tâches de fond ; voit le dossier des données en lecture seule (sonde disque) |
| `backup`      | `sylas-backup` (construite)         | cron : sauvegarde à 3 h 17, test de restauration le 1er du mois à 4 h 47     |
| `tailscale`   | `tailscale/tailscale`               | La seule porte d'entrée ; machine `sylas` du tailnet                         |
| `caddy`       | `caddy`                             | Dans le réseau de Tailscale : HTTPS sur `<SYLAS_DOMAIN>`, `:3001` et `:8010` |
| `uptime-kuma` | `louislam/uptime-kuma`              | Surveillance (sonde sur `/api/health`, mot-clé `"worker":"ok"`)              |

Profil `documents` (lot 3, facultatif : `docker compose --profile documents …`) :

| Service             | Image                                 | Rôle                                                                                  |
| ------------------- | ------------------------------------- | ------------------------------------------------------------------------------------- |
| `paperless-db-init` | `pgvector/pgvector` (même que `db`)   | Crée la base et le rôle `paperless` (qui ne peut pas ouvrir celle de SYLAS), s'arrête |
| `paperless-broker`  | `valkey/valkey`                       | File de tâches de Paperless ; aucun port publié                                       |
| `paperless`         | `ghcr.io/paperless-ngx/paperless-ngx` | OCR et classement ; interface sur `https://<SYLAS_DOMAIN>:8010` par Caddy             |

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
```

Restaurer : [restaurer.md](../docs/runbooks/restaurer.md) (Paperless compris). Changer de NAS : [changer-de-nas.md](../docs/runbooks/changer-de-nas.md). Installer Paperless : [installer-paperless.md](../docs/runbooks/installer-paperless.md).

## Sécurité du déploiement

- Aucun port publié : seul Caddy écoute, et seulement dans le réseau de Tailscale.
- Secrets montés en lecture seule dans `/run/secrets`, lus via `NOM_FILE` ; jamais dans les variables d'environnement ni les images.
- `web`, `worker`, `migrate` : utilisateur non privilégié, `cap_drop: ALL`, `no-new-privileges`.
- La CI construit les trois images, démarre la pile, fait une sauvegarde et un test de restauration à chaque pull request.
