# Changer d'hôte

Passer du Mac au serveur, du serveur au NAS, ou remplacer une machine morte, volée ou trop petite ([ADR 0043](../decisions/0043-profils-de-deploiement.md)). Tout repart de **Bitwarden** (secrets) et de la **sauvegarde hors site** (Google Drive ou Storage Box). Les commandes `docker compose` se lancent dans le dossier `deploy/` de la machine concernée.

## 0. Un déménagement prévu (l'ancien hôte marche encore)

1. Sur l'ancien hôte : `docker compose run --rm backup backup.sh manual` (dernière sauvegarde), puis `docker compose down`.
2. Console Tailscale : **supprimer la machine `sylas`** de l'ancien hôte (sinon le nouvel hôte prendrait le nom `sylas-1`, et les passkeys ne marcheraient plus).
3. Garder l'ancien hôte et ses données **un mois**, éteint : c'est le plan de retour. Pour revenir, le rallumer après avoir supprimé la machine `sylas` du nouvel hôte.
4. Puis les étapes 2 à 4 ci-dessous.

## 1. Si l'ancienne machine a été volée

1. Console Tailscale : **supprimer la machine `sylas`** (elle ne peut plus joindre le tailnet).
2. Couper l'accès de l'ancienne machine à la sauvegarde : Storage Box (nouveau mot de passe, ancienne clé SSH retirée) ou Google Drive (compte Google › Sécurité › accès tiers : retirer l'accès de rclone, puis refaire [sauvegarde-google-drive.md](sauvegarde-google-drive.md), étape 2).
3. Considérer tous les secrets comme compromis : en générer de nouveaux après la restauration ([cles-et-secrets.md](cles-et-secrets.md)), changer le mot de passe de SYLAS.

## 2. Installer le nouvel hôte

Suivre le runbook de l'hôte — [Mac](installer-sur-le-mac.md), [serveur](installer-sur-un-serveur.md) ou [NAS](installer-sur-le-nas.md) — jusqu'à la construction des images, avec deux différences :

- **Secrets** : ne pas en générer ; recréer `secrets/` à l'identique depuis Bitwarden (mêmes fichiers, même contenu), y compris `storagebox_ssh_key` et `rclone_config`. Le même `RESTIC_REPOSITORY` dans `.env`.
- **Même nom Tailscale** (`TS_HOSTNAME=sylas`) si possible : l'adresse `sylas.<tailnet>.ts.net` ne change pas, et **les passkeys restent valables**. Si l'ancien nom est encore pris dans la console, supprimer d'abord l'ancienne machine.

## 3. Restaurer les données

```bash
docker compose up -d db
docker compose run --rm backup restore.sh latest --confirmer
```

Si Paperless-ngx était installé (lot 3), sa base puis ses fichiers, **avant** de tout démarrer. Le dossier `data/paperless/media`, créé vide par Docker, est remplacé :

```bash
docker compose --profile documents run --rm paperless-db-init
docker compose run --rm backup restore-paperless.sh latest --confirmer
sudo rmdir data/paperless/media
sudo mv data/backups/restauration-paperless/paperless/media data/paperless/media
```

Si Actual Budget était installé (lot 4), ses données, extraites puis mises à leur place (le dossier `data/actual` n'existe pas encore) :

```bash
docker compose run --rm backup restore-actual.sh latest
sudo mv data/backups/restauration-actual/actual data/actual
```

Puis tout démarrer (avec `--profile documents` et `--profile finances` pour Paperless et Actual, ou `COMPOSE_PROFILES=documents,finances` dans `.env`) :

```bash
docker compose up -d
docker compose --profile documents exec paperless document_index reindex   # Paperless seulement
```

L'adresse de Paperless dans SYLAS ne change pas ; si le nom Tailscale a changé, rebrancher Paperless avec sa nouvelle adresse dans le navigateur (Réglages › Documents). Même chose pour Actual (Réglages › Finances) ; et dans Enable Banking, l'adresse de retour (`https://<nouveau domaine>:8020/enablebanking/auth_callback`) doit suivre, sinon relier un compte échoue.

## 4. Vérifier

- Connexion par passkey depuis l'iPhone (si le nom a changé : mot de passe + code TOTP, puis nouvelle passkey dans Réglages › Sécurité).
- Notifications : réabonner chaque appareil si les clés VAPID ont changé.
- `docker compose run --rm backup backup.sh manual` puis `restore-test.sh` : la chaîne de sauvegarde repart.
- Recette complète : [VERIFICATION-00.md](../recette/VERIFICATION-00.md), partie NAS (valable pour tout hôte).
- Réglages › Budget : mettre à jour les coûts fixes (ajouter le serveur, ou le retirer en passant au NAS).
