# Installer Immich et brancher les photos des voyages

Quand : à l'installation du lot 6, puis pour changer la clé de SYLAS ou mettre Immich à jour. Décision : [ADR 0030](../decisions/0030-voyages-immich-et-carte.md).

Immich garde la **photothèque** sur le NAS (sauvegarde de l'iPhone, albums, visages, recherche). SYLAS n'y lit que les **dates, coordonnées et villes** des photos de tes voyages ; les images restent dans Immich, et la clé de SYLAS ne peut que lire et afficher. Sans Immich, les Voyages marchent sans photos.

Tout se fait dans le dossier `deploy/` du NAS.

## 0. Avant : la mémoire et la place

- **RAM** : Immich (serveur, reconnaissance des visages, recherche) demande environ 4 Go de plus que SYLAS seul. `free -h` doit montrer **au moins 6 Go disponibles** avant de démarrer ; sinon, ajouter la barrette prévue au plan directeur d'abord. Sans ça, le NAS swappe et SYLAS ralentit.
- **Disque** : la photothèque va dans `data/immich/library` (compter la taille de la photothèque iCloud, plus 10 % pour les vignettes).
- **Sauvegarde** : la photothèque est sauvegardée avec SYLAS (`BACKUP_IMMICH=1` dans `deploy/.env`, sans les vignettes ni les vidéos réencodées, qu'Immich sait refaire). Vérifier que la Storage Box a la place ; sinon, `BACKUP_IMMICH=0` et une autre sauvegarde des photos (iCloud reste une copie).

## 1. Le secret

Une installation neuve l'a déjà (`npm run keys:generate` le crée avec les autres). Sur un NAS installé avant le lot 6 :

```bash
openssl rand -hex 32 > secrets/immich_db_password
chmod 644 secrets/immich_db_password
```

Le copier dans Bitwarden (élément « SYLAS — Immich »). Sans lui, `docker compose up` refuse de démarrer (« secret … not found »).

## 2. Démarrer Immich

```bash
mkdir -p data/immich/library data/immich/postgres data/immich/model-cache data/immich/cache
docker compose --profile photos up -d
docker compose --profile photos logs -f immich-server   # attendre « Immich Server is listening » (premier démarrage : 1 à 2 minutes)
```

Puis, dans `deploy/.env`, ajouter `photos` à `COMPOSE_PROFILES` (par exemple `COMPOSE_PROFILES=documents,finances,photos`) : le rituel mensuel mettra Immich à jour avec le reste.

## 3. Le compte d'Immich et la sauvegarde de l'iPhone

1. Ouvrir `https://<SYLAS_DOMAIN>:8030` (par Tailscale, comme SYLAS). Le premier écran crée le **compte administrateur** : ton adresse, un mot de passe long, gardé dans Bitwarden.
2. Administration › Paramètres : laisser les valeurs par défaut (la base d'Immich est exportée chaque nuit dans `library/backups`, ce qui est sauvegardé avec la photothèque).
3. Sur l'iPhone : installer l'app **Immich**, adresse du serveur `https://<SYLAS_DOMAIN>:8030`, se connecter, puis **Sauvegarde** → choisir l'album « Récents » → activer la sauvegarde (et « en arrière-plan »). La première sauvegarde prend des heures : laisser l'iPhone branché, en Wi-Fi, Tailscale allumé.

Les photos doivent garder leur position (réglage iOS Appareil photo › Localisation « Lors de l'utilisation ») : c'est elle qui fait les lieux et les pins.

## 4. La clé de SYLAS

1. Dans Immich : avatar → **Paramètres du compte** → **Clés d'API** → **Nouvelle clé d'API**.
2. Nom `SYLAS` ; permissions : cocher **seulement** `asset.read` et `asset.view`.
3. Créer, copier la clé (elle ne s'affiche qu'une fois).

## 5. Brancher Immich dans SYLAS

1. SYLAS → **Réglages › Photos et carte** (connexion de moins de 30 minutes).
2. Adresse d'Immich sur le NAS : `http://immich-server:2283` (déjà remplie) ; adresse ouverte dans le navigateur : `https://<SYLAS_DOMAIN>:8030` (pour le lien « tout voir dans Immich » des voyages) ; coller la clé.
3. **Brancher Immich**. SYLAS vérifie la version (3.2 ou plus récente) et la clé avant de la garder, chiffrée : l'écran affiche « Immich 3.4.0 branché ».

Les photos sont lues toutes les heures, cinq voyages par passage (d'abord ceux jamais lus). Sur la fiche d'un voyage, **Relire les photos** le fait passer en tête.

## 6. Vérifier

- La fiche d'un voyage passé montre ses photos (vignettes servies par SYLAS), une couverture, et, s'il n'avait pas d'itinéraire, ses villes comme étapes.
- **Voyages › Lieux** et **Voyages › Carte** : les villes des photos, avec leurs dates.
- La sauvegarde de la nuit suivante dit « … + Immich » (Réglages › Système, ou `docker compose run --rm backup backup.sh manual`).

## Changer la clé

Créer une nouvelle clé dans Immich (étape 4), la coller dans Réglages › Photos et carte, **Brancher Immich** ; puis supprimer l'ancienne dans Immich. **Débrancher Immich** dans SYLAS efface le connecteur et sa clé ; les photos déjà lues restent sur les voyages.

## Mettre Immich à jour

Les versions sont épinglées dans `compose.yaml` (serveur et machine learning à la même version ; base et Valkey par empreinte). Immich change souvent et casse parfois : lire les notes de version (<https://github.com/immich-app/immich/releases>) avant de monter, et suivre leur fichier `docker-compose.yml` pour la base. Une mise à jour passe par une pull request qui change les quatre images ensemble ; `tests/unit/deploy-images.test.ts` refuse un serveur et une IA de versions différentes.

**Passer de la version 3 à la version 4** : suivre [immich-version-4.md](immich-version-4.md) avant de déployer. Une version majeure ne se défait pas en remettant l'ancienne image.

À la mise à jour majeure suivante, changer aussi `PREVIOUS_IMMICH` (`.github/workflows/deploiement.yml`) : la CI répète le passage et le retour en arrière sur un Immich jetable.

## En cas de problème

| Ce qu'on voit                                     | Cause probable et remède                                                                                                                                |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| « Immich refuse la clé » au branchement           | Clé mal copiée, ou supprimée dans Immich : en recréer une (étape 4)                                                                                     |
| « Immich … trop ancien »                          | Version inférieure à 3.2 : mettre Immich à jour                                                                                                         |
| Réglages › Connecteurs : Immich « à réautoriser » | La clé a été supprimée ou ses permissions réduites : nouvelle clé, rebrancher                                                                           |
| Un voyage n'a pas de photos                       | Pas de dates, photos pas encore sauvegardées depuis l'iPhone, ou prises hors des jours du voyage : vérifier dans Immich, puis « Relire les photos »     |
| Des photos sans lieu                              | Localisation coupée dans l'appareil photo, ou géocodage d'Immich pas encore passé (Administration › Tâches › « Extraction des métadonnées »)            |
| Le NAS rame depuis Immich                         | Mémoire insuffisante : Administration › Tâches, mettre en pause « Reconnaissance faciale » et « Recherche intelligente » pendant la première sauvegarde |
