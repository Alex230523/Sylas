# Restaurer une sauvegarde

À utiliser quand des données sont perdues ou abîmées et qu'il faut revenir à l'état d'une sauvegarde. **Tout ce qui a été fait depuis cette sauvegarde est perdu** : choisir l'instantané avec soin.

SYLAS, Paperless-ngx (lot 3), Actual Budget (lot 4), Immich (lot 6) et Home Assistant (lot 9) se restaurent séparément : la base de SYLAS avec les étapes 1 à 4, Paperless avec la section [Paperless-ngx](#paperless-ngx), Actual avec la section [Actual Budget](#actual-budget), Immich avec la section [Immich](#immich), Home Assistant avec la section [Home Assistant](#home-assistant). Si plusieurs sont abîmés, les restaurer **depuis le même instantané**.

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

1. récupère le dump de SYLAS seul (pas les fichiers de Paperless, qui sont dans le même instantané) et vérifie qu'il se relit ;
2. prend un **dump de sécurité de l'état actuel** (`data/backups/local/avant-restauration-….dump`) ;
3. crée le rôle de lecture des proches (`sylas_member`, lot 16) s'il manque : il vit dans le serveur PostgreSQL, pas dans le dump, qui lui accorde pourtant des droits ;
4. restaure en **une seule transaction** : en cas d'erreur, la base reste exactement comme avant.

Au redémarrage, le service `migrate` accorde de nouveau ce rôle à SYLAS : les espaces des proches se rouvrent sans rien faire.

## 4. Relancer et vérifier

```bash
docker compose up -d
docker compose logs --tail=30 migrate web worker
```

Ouvrir SYLAS, vérifier les données attendues et Réglages › Journaux. Les sessions ouvertes après la sauvegarde n'existent plus : se reconnecter.

Si Paperless tourne, rien à faire de son côté : SYLAS relit les fiches modifiées depuis la date de la sauvegarde.

## Revenir en arrière

Si la restauration n'était pas la bonne : recommencer l'étape 3 avec le dump de sécurité `avant-restauration-….dump`.

## Paperless-ngx

Chaque sauvegarde contient la base de Paperless et ses fichiers (`data/paperless/media`). Son index de recherche et son modèle de classement (`data/paperless/data`) n'y sont pas : ils se reconstruisent.

1. Arrêter Paperless (SYLAS et la base restent allumés) :

   ```bash
   docker compose --profile documents stop paperless
   ```

2. Restaurer sa base et récupérer ses fichiers :

   ```bash
   docker compose run --rm backup restore-paperless.sh latest --confirmer      # ou un identifiant d'instantané
   ```

   Le script refuse de commencer tant que Paperless est connecté à sa base. Il prend un dump de sécurité (`data/backups/local/avant-restauration-paperless-….dump`), restaure dans une base neuve, puis l'échange avec l'actuelle en une transaction : en cas d'erreur, rien ne change. Les fichiers sont seulement extraits, dans `data/backups/restauration-paperless/paperless/media`.

3. Remettre les fichiers en place, sans rien supprimer :

   ```bash
   sudo mv data/paperless/media data/paperless/media-avant-restauration
   sudo mv data/backups/restauration-paperless/paperless/media data/paperless/media
   ```

4. Redémarrer, reconstruire l'index de recherche, puis contrôler que chaque document a son fichier :

   ```bash
   docker compose --profile documents up -d
   docker compose --profile documents exec paperless document_index reindex
   docker compose --profile documents exec paperless document_sanity_checker
   ```

   Paperless remet lui-même le bon propriétaire sur ses fichiers au démarrage. Le classement automatique se réentraîne seul dans l'heure.

5. Dans SYLAS, **Réglages › Documents → Brancher Paperless** à nouveau : SYLAS relit toutes les fiches (titres et étiquettes d'avant la panne) et retire celles des documents qui n'existent plus. Si le jeton est refusé, il a été créé après la sauvegarde : en créer un autre ([installer-paperless.md](installer-paperless.md), étape 3).

6. Une fois tout vérifié : supprimer `data/paperless/media-avant-restauration` et `data/backups/restauration-paperless`.

Un fichier envoyé à Paperless juste avant la panne passe « en échec » au bout de 24 heures (Documents › À ranger) : **Réessayer** le renvoie.

Revenir en arrière : Paperless arrêté, remettre `media-avant-restauration` à sa place, puis restaurer la base depuis son dump de sécurité (la base seule ; les fichiers ne sont pas touchés) :

```bash
docker compose run --rm backup restore-paperless.sh /backups/local/avant-restauration-paperless-2026-12-03T101500.dump --confirmer
```

## Actual Budget

Chaque sauvegarde contient `data/actual` : le compte du serveur, les budgets et les réglages d'Enable Banking. Le test de restauration du mois vérifie chaque base (« Actual : N base(s) intègre(s) »).

1. Arrêter Actual et le worker (la copie de travail des budgets, en mémoire, disparaît avec lui) :
   ```bash
   docker compose --profile finances stop actual
   docker compose stop worker
   ```
2. Extraire l'instantané (rien n'est remplacé ; chaque base est contrôlée) :
   ```bash
   docker compose run --rm backup restore-actual.sh latest      # ou un identifiant d'instantané
   ```
   Le script s'arrête sur une base abîmée : essayer alors un instantané plus ancien.
3. Mettre les données restaurées à leur place, en gardant l'actuel :
   ```bash
   sudo mv data/actual data/actual-avant-restauration
   sudo mv data/backups/restauration-actual/actual data/actual
   ```
4. Relancer :
   ```bash
   docker compose --profile finances up -d actual
   docker compose up -d worker
   ```
5. Ouvrir `https://<SYLAS_DOMAIN>:8020` : se reconnecter si Actual le demande. Un navigateur qui gardait une copie plus récente d'un budget peut y renvoyer ses changements : c'est voulu après une perte. La synchro bancaire suivante reprend les transactions des derniers jours ; SYLAS relit chaque budget dans les 15 minutes (ce qui n'existe plus dans Actual est archivé). Si Actual refuse le mot de passe de SYLAS (changé après la sauvegarde) : Réglages › Finances › Mot de passe d'Actual.
6. Une fois tout vérifié : supprimer `data/actual-avant-restauration` et `data/backups/restauration-actual`.

Revenir en arrière : Actual arrêté, remettre `data/actual-avant-restauration` à la place de `data/actual`, relancer.

Pour défaire une erreur dans un budget (une catégorie supprimée…), mieux vaut la corriger dans Actual : restaurer ramène **tout** le serveur à la date de l'instantané.

## Immich

Chaque sauvegarde contient `data/immich/library` (lot 6, si `BACKUP_IMMICH=1`) : les originaux des photos et vidéos, et l'export de la base d'Immich qu'Immich écrit chaque nuit dans `library/backups` (albums, visages, réglages). Les vignettes et vidéos réencodées n'y sont pas : Immich les refait après la restauration. Les métadonnées lues par SYLAS (photos des voyages) sont dans la base de SYLAS, restaurée à part.

1. Arrêter Immich (sa base reste allumée) :
   ```bash
   docker compose --profile photos stop immich-server immich-machine-learning
   ```
2. Extraire l'instantané (rien n'est remplacé ; le dernier export de la base est contrôlé) :
   ```bash
   docker compose run --rm backup restore-immich.sh latest      # ou un identifiant d'instantané
   ```
   Le script nomme l'export de la base qu'il a trouvé (`library/backups/immich-db-backup-….sql.gz`).
3. Mettre la photothèque restaurée à sa place, en gardant l'actuelle :
   ```bash
   sudo mv data/immich/library data/immich/library-avant-restauration
   sudo mv data/backups/restauration-immich/library data/immich/library
   ```
4. Recharger la base d'Immich depuis cet export (base neuve, l'ancienne gardée de côté) :
   ```bash
   docker compose --profile photos stop immich-db
   sudo mv data/immich/postgres data/immich/postgres-avant-restauration
   docker compose --profile photos up -d immich-db      # attendre « healthy » : docker compose ps immich-db
   gunzip --stdout data/immich/library/backups/immich-db-backup-<date>.sql.gz \
     | sed "s/SELECT pg_catalog.set_config('search_path', '', false);/SELECT pg_catalog.set_config('search_path', 'public, pg_catalog', true);/g" \
     | docker compose --profile photos exec -T immich-db psql --dbname=postgres --username=immich
   ```
   (`sudo` devant `gunzip` si le fichier appartient à root.)
5. Relancer Immich :
   ```bash
   docker compose --profile photos up -d
   ```
   Ouvrir `https://<SYLAS_DOMAIN>:8030` : albums et photos sont là ; les vignettes se refont en arrière-plan (Administration › Tâches). La clé de SYLAS fait partie de la base restaurée : si elle a été créée après la sauvegarde, en recréer une et la rebrancher ([installer-immich.md](installer-immich.md#changer-la-clé)).
6. Une fois tout vérifié : supprimer `data/immich/library-avant-restauration`, `data/immich/postgres-avant-restauration` et `data/backups/restauration-immich`.

Revenir en arrière : Immich arrêté (`docker compose --profile photos stop`), remettre les deux dossiers `-avant-restauration` à leur place, relancer.

Une photo supprimée par erreur se retrouve d'abord dans la **corbeille d'Immich** (30 jours) : pas besoin de restaurer pour elle.

## Home Assistant

Chaque sauvegarde contient `data/homeassistant` (lot 9, si le profil « maison » est installé) : appareils, pièces, scènes, automatisations, comptes et jetons. Son **historique** (base `home-assistant_v2.db`) n'y est pas : les courbes repartent de zéro. La copie de la maison dans SYLAS se refait seule au passage suivant du worker.

1. Arrêter Home Assistant :
   ```bash
   docker compose --profile maison stop homeassistant
   ```
2. Extraire la configuration de l'instantané, à côté (rien n'est remplacé) :
   ```bash
   docker compose run --rm backup restore-homeassistant.sh latest      # ou un identifiant d'instantané
   ```
3. La mettre à sa place, en gardant l'actuelle :
   ```bash
   sudo mv data/homeassistant data/homeassistant-avant-restauration
   sudo mv data/backups/restauration-homeassistant/homeassistant data/homeassistant
   docker compose --profile maison up -d
   ```
4. Ouvrir `https://<SYLAS_DOMAIN>:8040` et la page Maison de SYLAS. Si le jeton de SYLAS a été créé après la sauvegarde, en recréer un ([installer-home-assistant.md](installer-home-assistant.md#changer-le-jeton-débrancher)). Une fois tout vérifié : supprimer `data/homeassistant-avant-restauration` et `data/backups/restauration-homeassistant`.

## Si la base ne démarre plus du tout

1. `docker compose stop` puis déplacer `data/postgres` vers `data/postgres-abime` (ne rien supprimer).
2. `docker compose up -d db` : une base neuve et vide est créée (avec les bons réglages UTF-8).
3. Étape 3 ci-dessus, puis `docker compose up -d`.
4. Si Paperless était installé, sa base était dans le même PostgreSQL : la recréer vide, puis suivre la section [Paperless-ngx](#paperless-ngx) (étapes 2 à 6) :

   ```bash
   docker compose --profile documents run --rm paperless-db-init
   ```
