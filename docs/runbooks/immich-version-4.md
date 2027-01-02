# Passer Immich de la version 3 à la version 4

Quand : une seule fois, **avant** de lancer `mettre-a-jour.sh` avec la version 4 sur `main`. Compter 30 minutes, plus le temps de la sauvegarde.

Si le profil `photos` n'est pas dans `COMPOSE_PROFILES` et qu'Immich n'a jamais été installé, il n'y a rien à faire : la version 4 sera simplement celle de l'installation.

## Ce qui change

- **La base reste la même** (PostgreSQL 16, VectorChord 0.4.3). Immich 4 exige VectorChord 0.4 au moins : c'est bon. PostgreSQL 19 est conseillé, pas exigé ; ce sera une autre mise à jour, à part.
- **Le retour en arrière demande la copie de l'étape 3.** Immich 4 transforme sa base au premier démarrage ; remettre l'ancienne image ne suffit pas.
- **L'app iPhone** doit être en version 3 ou 4. La version 2 ne marche plus.
- **Liens partagés** : un nouveau lien n'autorise plus l'envoi de photos d'office.
- **SYLAS** : rien à changer, la clé et l'adresse restent les mêmes.

Source : [guide officiel de migration](https://immich.app/blog/v4-migration), lu le 1er janvier 2027.

## 1. Vérifier avant

Dans le dossier `deploy/` (`~/Sylas/app/deploy` sur le Mac) :

```bash
docker compose --profile photos ps
docker compose --profile photos images immich-server immich-db
df -h .
```

- `immich-server` et `immich-db` tournent ; le serveur est en **v3**, la base en `16-vectorchord0.4.3`. Une autre base : s'arrêter et demander.
- Au moins 20 Go libres.
- Sur l'iPhone : mettre l'app Immich à jour dans l'App Store, l'ouvrir, attendre que la sauvegarde en cours soit finie.

Noter dans Immich le nombre de photos et de vidéos (Administration › Statistiques du serveur).

## 2. Sauvegarder la photothèque

```bash
docker compose run --rm backup backup.sh manual
```

Le message doit finir par « … + Immich ». Sinon (`BACKUP_IMMICH=0`, par exemple), s'assurer d'abord qu'une autre copie des photos existe.

## 3. Copier la base d'Immich

```bash
docker compose --profile photos exec -T immich-db pg_dump --clean --if-exists --dbname=immich --username=immich | gzip > ~/immich-avant-v4.sql.gz
gzip -t ~/immich-avant-v4.sql.gz && gunzip --stdout ~/immich-avant-v4.sql.gz | grep "PostgreSQL database dump complete"
docker compose --profile photos stop immich-server immich-machine-learning immich-db
sudo cp -a data/immich/postgres data/immich/postgres-avant-v4
```

La deuxième ligne doit afficher « PostgreSQL database dump complete ». **Si elle n'affiche rien, s'arrêter ici** et relancer Immich (`docker compose --profile photos up -d`).

Le fichier et le dossier contiennent des données privées : ils restent sur la machine, jamais dans Git.

## 4. Mettre à jour

```bash
./mettre-a-jour.sh
docker compose --profile photos logs -f immich-server     # attendre « Immich Server is listening », puis Ctrl+C
```

## 5. Vérifier

1. `https://<SYLAS_DOMAIN>:8030` s'ouvre, et affiche la version 4.
2. Le nombre de photos et de vidéos est celui de l'étape 1 ; une photo ancienne et une vidéo s'ouvrent ; les albums sont là.
3. La recherche trouve une photo par son contenu (« plage »).
4. Sur l'iPhone : l'app se connecte, et une photo prise maintenant arrive dans Immich.
5. SYLAS : Réglages › Photos et carte ne signale rien ; une fiche de voyage montre ses photos.

Garder la copie une semaine, puis :

```bash
sudo rm -rf data/immich/postgres-avant-v4
rm ~/immich-avant-v4.sql.gz
```

## Revenir à la version 3

Les photos ajoutées **après** la mise à jour ne seront plus connues d'Immich : vérifier ensuite sur l'iPhone qu'elles repartent.

1. Écrire la version d'avant dans un fichier à part, sans toucher au code :

   ```bash
   cat > ~/retour-immich.yaml <<'FIN'
   services:
     immich-server:
       image: ghcr.io/immich-app/immich-server:v3.4.2
     immich-machine-learning:
       image: ghcr.io/immich-app/immich-machine-learning:v3.4.2
   FIN
   ```

2. Remettre la base d'avant, en gardant celle de la version 4 de côté :

   ```bash
   docker compose --profile photos stop immich-server immich-machine-learning immich-db
   sudo mv data/immich/postgres data/immich/postgres-v4
   sudo cp -a data/immich/postgres-avant-v4 data/immich/postgres
   ```

3. Relancer avec ce fichier. `compose.local.yaml` est la surcharge du Mac ; sur une autre machine, mettre celle de `COMPOSE_FILE` dans `.env` :

   ```bash
   docker compose -f compose.yaml -f compose.local.yaml -f ~/retour-immich.yaml --profile photos up -d immich-server immich-machine-learning
   ```

4. **Ne plus lancer `mettre-a-jour.sh`** avant qu'une pull request ait remis la version 3 sur `main` : il réinstallerait la version 4.
