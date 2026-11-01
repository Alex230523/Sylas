# Restaurer une sauvegarde

À utiliser quand des données sont perdues ou abîmées et qu'il faut revenir à l'état d'une sauvegarde. **Tout ce qui a été fait depuis cette sauvegarde est perdu** : choisir l'instantané avec soin.

## 1. Choisir la sauvegarde

```bash
cd /volume1/sylas/app/deploy
docker compose run --rm backup restic snapshots --host sylas     # instantanés hors site (date, identifiant)
ls -lh data/backups/local/                                       # dumps locaux des 7 derniers jours
```

## 2. Arrêter SYLAS (la base reste allumée)

```bash
docker compose stop web worker
```

## 3. Restaurer

Une des trois sources :

```bash
docker compose run --rm backup restore.sh latest --confirmer                          # dernier instantané hors site
docker compose run --rm backup restore.sh 4f2a9c1e --confirmer                        # un instantané précis
docker compose run --rm backup restore.sh /backups/local/sylas-2026-11-02T031700.dump --confirmer   # dump local
```

Le script :

1. vérifie que le dump se relit ;
2. prend un **dump de sécurité de l'état actuel** (`data/backups/local/avant-restauration-….dump`) ;
3. restaure en **une seule transaction** : en cas d'erreur, la base reste exactement comme avant.

## 4. Relancer et vérifier

```bash
docker compose up -d
docker compose logs --tail=30 migrate web worker
```

Ouvrir SYLAS, vérifier les données attendues et le journal. Les sessions ouvertes après la sauvegarde n'existent plus : se reconnecter.

## Revenir en arrière

Si la restauration n'était pas la bonne : recommencer l'étape 3 avec le dump de sécurité `avant-restauration-….dump`.

## Si la base ne démarre plus du tout

1. `docker compose stop` puis déplacer `data/postgres` vers `data/postgres-abime` (ne rien supprimer).
2. `docker compose up -d db` : une base neuve et vide est créée (avec les bons réglages UTF-8).
3. Étape 3 ci-dessus, puis `docker compose up -d`.
