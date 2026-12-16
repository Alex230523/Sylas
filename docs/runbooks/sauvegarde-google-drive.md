# Sauvegarde hors site sur Google Drive

Choix d'Alex du 15 décembre 2026 ([ADR 0043](../decisions/0043-profils-de-deploiement.md)) : la copie hors site part sur son Google Drive, sans frais. restic **chiffre avant l'envoi** : Google ne voit que des blocs illisibles, et rien ne se relit sans le mot de passe restic (dans Bitwarden). Durée : 20 minutes.

## 1. Un identifiant OAuth à soi (une fois)

rclone ne peut plus utiliser son identifiant partagé : Google exige le sien depuis 2026 ([rclone, Google Drive](https://rclone.org/drive/)). On réutilise l'application Google créée pour Gmail ([brancher-gmail.md](brancher-gmail.md)) :

1. [Google Cloud Console](https://console.cloud.google.com) → le même projet que pour Gmail → **API et services** → **Bibliothèque** → activer **Google Drive API**.
2. **Google Auth Platform** → **Accès aux données** → ajouter la portée `.../auth/drive.file` (seulement les fichiers créés par rclone, rien d'autre de ton Drive).
3. **Clients** → **Créer un client** → type **Application de bureau**, nom « SYLAS — sauvegarde ». Noter l'**ID client** et le **code secret**.
4. L'idéal : l'application **publiée** (« En production »), sinon Google coupe l'accès au bout de 7 jours. Publier demande une page d'accueil et une politique de confidentialité **sur un domaine à toi** : sans domaine, elle reste « en test » et il faut reconnecter rclone chaque semaine ([plus bas](#si-lapplication-reste-en-test)). C'est le cas d'Alex en décembre 2026.

## 2. La configuration de rclone, sur le Mac

```bash
brew install rclone          # ou : https://rclone.org/downloads/
rclone config
```

Répondre :

| Question                  | Réponse                                                                                               |
| ------------------------- | ----------------------------------------------------------------------------------------------------- |
| New remote                | `n`, nom **`gdrive`**                                                                                 |
| Storage                   | `drive`                                                                                               |
| client_id / client_secret | ceux de l'étape 1.3                                                                                   |
| scope                     | **`drive.file`**                                                                                      |
| service_account_file      | (vide)                                                                                                |
| Edit advanced config      | `n`                                                                                                   |
| Use web browser           | `y` : se connecter avec le compte Google choisi, accepter l'avertissement « application non validée » |
| Shared Drive              | `n`                                                                                                   |

Vérifier : `rclone mkdir gdrive:sylas-sauvegardes && rclone lsd gdrive:` montre le dossier.

## 3. La donner à SYLAS

Sur la machine de SYLAS (le Mac au lot 14, puis le serveur), dans `deploy/` :

```bash
rclone config show gdrive > secrets/rclone_config   # sur le Mac ; sinon, copier le texte affiché
chmod 644 secrets/rclone_config
```

Le fichier commence par `[gdrive]` et contient un jeton : c'est un **secret**. Le copier dans Bitwarden (note « SYLAS — secrets »), puis dans `deploy/.env` :

```bash
RESTIC_REPOSITORY=rclone:gdrive:sylas-sauvegardes
```

## Si l'application reste « en test »

Google retire le jeton de rclone 7 jours après la connexion. La sauvegarde de la nuit échoue alors, Réglages › Système passe au rouge et une notification part sur l'iPhone. Chaque semaine (un rappel le dimanche suffit), sur le Mac, dans `deploy/` :

```bash
rclone config reconnect gdrive:                      # le navigateur s'ouvre : accepter
rclone config show gdrive > secrets/rclone_config
chmod 644 secrets/rclone_config
rm -f data/backups/rclone/rclone.conf
docker compose up -d backup
docker compose run --rm backup backup.sh manual     # finit par « réussi »
```

Mettre à jour la copie de `rclone_config` dans Bitwarden. Pour en sortir : un domaine à toi (une dizaine d'euros par an, à décider), ou la sauvegarde du serveur européen ([installer-sur-un-serveur.md](installer-sur-un-serveur.md)).

## 4. Première sauvegarde et premier test

```bash
docker compose up -d backup
docker compose run --rm backup backup.sh manual
docker compose run --rm backup restore-test.sh
```

Les deux finissent par « réussi ». Dans Google Drive, le dossier `sylas-sauvegardes` contient `config`, `data/`, `index/`… : des fichiers chiffrés, normal. Réglages › **Système** passe au vert au prochain passage du worker.

## En cas de problème

| Symptôme                                                    | Piste                                                                                                                                                                                         |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Le conteneur `backup` s'arrête : « rclone_config est vide » | L'étape 3 manque, ou le fichier est vide                                                                                                                                                      |
| `invalid_grant` / jeton expiré                              | Accès retiré ou application restée « en test » : refaire l'étape 2 (`rclone config reconnect gdrive:`), l'étape 3, puis `rm data/backups/rclone/rclone.conf` et `docker compose up -d backup` |
| Quota dépassé                                               | Les 15 Go gratuits sont partagés avec Gmail et Google Photos : voir la place prise par `sylas-sauvegardes`, ou passer à la Storage Box (`installer-sur-le-nas.md`, étape 6)                   |
| Changer de client OAuth plus tard                           | Avec `drive.file`, rclone ne voit plus les fichiers créés sous l'ancien client : garder le même client, ou repartir d'un dossier neuf                                                         |

rclone renouvelle seul le jeton d'accès ; il écrit la configuration à jour dans `data/backups/rclone/rclone.conf` (copie créée depuis le secret au premier démarrage).
