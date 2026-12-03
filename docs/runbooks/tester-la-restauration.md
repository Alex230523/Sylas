# Tester la restauration

« Une sauvegarde jamais restaurée ne compte pas. » Deux niveaux de test.

## Chaque mois : automatique

Le service `backup` lance `restore-test.sh` le 1er de chaque mois à 4 h 47 :

1. `restic check` sur 5 % des données du dépôt (intégrité) ;
2. récupération des **derniers dumps depuis la Storage Box** (pas la copie locale) : celui de SYLAS et, depuis le lot 3, celui de Paperless-ngx ; depuis le lot 4, les données d'Actual Budget ;
3. restauration dans un PostgreSQL **jetable** démarré dans le conteneur (la base de production n'est pas touchée) ;
4. contrôles : repère du socle, nombre de migrations, éléments, événements, audit, compte, recherche française ; pour Paperless, ses tables et le nombre de ses fichiers dans l'instantané (comptés sans être téléchargés) ; pour Actual, l'intégrité de chaque base SQLite (`PRAGMA integrity_check`) et le nombre de budgets ;
5. résultat dans `backup_runs` : le cockpit (panneau Système) l'affiche ; la santé du système alerte si aucun test n'a réussi depuis 100 jours.

À la demande :

```bash
docker compose run --rm backup restore-test.sh
docker compose exec db psql -U sylas -d sylas -c "SELECT kind, status, finished_at, message FROM backup_runs ORDER BY id DESC LIMIT 5"
```

## Chaque trimestre : sur une machine vierge

Le vrai scénario « le NAS a brûlé ». Sur un ordinateur avec Docker (le Mac suffit), **sans** rien reprendre du NAS sauf Bitwarden :

1. `git clone` du dépôt, `cd app/deploy`.
2. Recréer `secrets/` depuis Bitwarden (tous les fichiers) et `.env` depuis `.env.example` (mêmes `STORAGEBOX_*`, `RESTIC_REPOSITORY`).
3. Construire et démarrer la base :
   ```bash
   docker compose build migrate backup
   docker compose up -d db
   ```
4. Restaurer la dernière sauvegarde hors site :
   ```bash
   docker compose run --rm backup restore.sh latest --confirmer
   ```
5. Vérifier :
   ```bash
   docker compose run --rm migrate node --import tsx scripts/migrate.ts --status   # tout « appliquée »
   docker compose run --rm migrate npm run owner:status                            # compte, TOTP, passkeys
   ```
6. Si Paperless-ngx est installé (lot 3) : sa base et ses fichiers.
   ```bash
   docker compose --profile documents run --rm paperless-db-init
   docker compose run --rm backup restore-paperless.sh latest --confirmer
   sudo find data/backups/restauration-paperless/paperless/media/documents/originals -type f | wc -l   # autant que dans Paperless
   ```
7. Si Actual Budget est installé (lot 4) : ses données, avec leurs bases contrôlées.
   ```bash
   docker compose run --rm backup restore-actual.sh latest     # « N base(s) intègre(s) »
   sudo find data/backups/restauration-actual/actual/user-files -name 'file-*.blob' | wc -l   # autant que de budgets
   ```
8. Noter la date et le résultat dans l'historique ci-dessous, puis `docker compose down -v` et supprimer le dossier.

Ce test prouve que **Bitwarden + la Storage Box suffisent** pour tout retrouver.

## Historique des tests trimestriels

| Date | Machine | Instantané | Résultat | Remarques |
| ---- | ------- | ---------- | -------- | --------- |
|      |         |            |          |           |
