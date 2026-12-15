# Clés et secrets

Sur le NAS, chaque secret est un fichier de `deploy/secrets/` (dossier 700, jamais dans Git), monté par Docker dans `/run/secrets` et lu via `NOM_FILE`. Chacun a **une copie dans Bitwarden** (note sécurisée « SYLAS — secrets du NAS »).

| Fichier                 | Sert à                                                                                          | Si on le perd                                                                                                | Changer                                                             |
| ----------------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------- |
| `better_auth_secret`    | Signer les sessions, chiffrer le secret TOTP                                                    | Sessions et TOTP illisibles : accès d'urgence puis nouveau TOTP                                              | Jamais, sauf compromission (voir plus bas)                          |
| `sylas_encryption_keys` | Chiffrer les champs sensibles (jetons des connecteurs, dossier de santé, coffre des documents…) | **Ces données sont perdues** : jetons à ressaisir, et le dossier de santé et le coffre deviennent illisibles | Rotation (voir plus bas)                                            |
| `database_password`     | Mot de passe de PostgreSQL                                                                      | Le redéfinir depuis le conteneur `db`                                                                        | Voir plus bas                                                       |
| `restic_password`       | Chiffrer le dépôt de sauvegarde                                                                 | **Sauvegardes hors site illisibles**                                                                         | `restic key add` puis `restic key remove`                           |
| `storagebox_ssh_key`    | Se connecter à la Storage Box                                                                   | Nouvelle clé, à ajouter dans la console Hetzner                                                              | Idem                                                                |
| `rclone_config`         | Écrire dans Google Drive (jeton OAuth de rclone, lot 14 ; vide si la Storage Box sert)          | Refaire `rclone config` ([sauvegarde-google-drive.md](sauvegarde-google-drive.md)) ; le dépôt reste lisible  | Retirer l'accès dans le compte Google, puis refaire `rclone config` |
| `vapid_private_key`     | Signer les notifications push                                                                   | Chaque appareil doit se réabonner                                                                            | Nouvelle paire, réabonner les appareils                             |
| `sylas_setup_token`     | Écran d'installation (une seule fois)                                                           | Aucun effet : le vider après l'installation                                                                  | —                                                                   |
| `paperless_db_password` | Mot de passe du rôle `paperless` dans PostgreSQL (lot 3)                                        | Le recréer : `paperless-db-init` remet le mot de passe au prochain démarrage                                 | Nouveau fichier, puis `docker compose --profile documents up -d`    |
| `paperless_secret_key`  | Clé de Paperless (sessions de son interface, lot 3)                                             | Les sessions de Paperless tombent ; se reconnecter                                                           | Nouveau fichier, redémarrer Paperless                               |

Ailleurs dans Bitwarden : le mot de passe de SYLAS, les **10 codes de récupération TOTP**, la clé du dossier chiffré du NAS, le compte Hetzner, le compte administrateur du NAS, d'Uptime Kuma et de Paperless (lot 3), le jeton GitHub de lecture.

## Secrets saisis dans SYLAS (lot 1)

Ils ne sont pas des fichiers : SYLAS les garde **chiffrés en base** (`sylas_encryption_keys`, contexte propre à chaque connecteur) ou n'en garde que l'empreinte. Une copie dans Bitwarden suffit pour les ressaisir.

| Secret                                              | Où il est saisi                                           | Si on le perd ou s'il fuit                                                                        |
| --------------------------------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Mot de passe d'application Apple (iCloud)           | Réglages › Agenda                                         | Le révoquer sur appleid.apple.com, en créer un autre ([runbook](connecter-apple-calendar.md))     |
| Lien d'abonnement Powerchair Manager                | Réglages › Agenda                                         | Régénérer le lien dans PCM, le recoller dans SYLAS                                                |
| Jetons de capture (Raccourcis iOS)                  | Réglages › Raccourcis iOS (empreinte seulement)           | Révoquer le jeton, en créer un nouveau ([runbook](raccourci-siri.md))                             |
| Secret de l'intégration Notion (import)             | Jamais en base : `NOTION_TOKEN_FILE` le temps de l'import | Révoquer l'intégration dans Notion ([runbook](importer-depuis-notion.md))                         |
| Mot de passe d'application des contacts iCloud      | Réglages › Contacts (ou repris de l'agenda)               | Le révoquer sur appleid.apple.com, en créer un autre ([runbook](brancher-les-contacts-icloud.md)) |
| Jeton d'API de Paperless                            | Réglages › Documents                                      | Le régénérer dans Paperless (Mon profil), le recoller ([runbook](installer-paperless.md))         |
| Jeton « documents » (Raccourci « Range ce ticket ») | Réglages › Raccourcis iOS (empreinte seulement)           | Révoquer le jeton, en créer un nouveau                                                            |

## Changer la clé de chiffrement (rotation)

1. Générer une clé : `docker compose run --rm --no-deps worker node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"`.
2. La mettre **en tête** du fichier `sylas_encryption_keys` : `k2027-01:<nouvelle>,k2026-10:<ancienne>`.
3. `docker compose up -d web worker`. Les nouveaux chiffrés utilisent la nouvelle clé ; les anciens restent lisibles.
4. Re-chiffrer les anciens (outil prévu ; depuis le lot 3, il couvre aussi le dossier de santé, les fichiers du coffre et la file d'import), puis retirer l'ancienne clé du fichier. **Tant que ce n'est pas fait, garder l'ancienne clé** : sans elle, les données chiffrées avec elle sont illisibles.
5. Mettre Bitwarden à jour.

## Changer le mot de passe de PostgreSQL

```bash
NEW="$(openssl rand -base64 32 | tr -d '/+=')"
docker compose exec db psql -U sylas -d sylas -c "ALTER USER sylas PASSWORD '$NEW'"
printf '%s\n' "$NEW" > secrets/database_password
docker compose up -d
```

## BETTER_AUTH_SECRET compromis

1. Nouveau secret dans `secrets/better_auth_secret` (Bitwarden aussi), `docker compose up -d web`.
2. Toutes les sessions tombent et le TOTP devient illisible : [accès d'urgence](acces-d-urgence.md) (`owner:recovery`), puis reconfigurer passkey et TOTP.

## Développement

En local, les secrets sont dans `.env.local` (jamais commité), générés par `npm run keys:generate`. Ne jamais réutiliser un secret de développement sur le NAS, ni l'inverse.
