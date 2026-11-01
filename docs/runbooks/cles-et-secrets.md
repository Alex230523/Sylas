# Clés et secrets

Sur le NAS, chaque secret est un fichier de `deploy/secrets/` (dossier 700, jamais dans Git), monté par Docker dans `/run/secrets` et lu via `NOM_FILE`. Chacun a **une copie dans Bitwarden** (note sécurisée « SYLAS — secrets du NAS »).

| Fichier                 | Sert à                                                  | Si on le perd                                                   | Changer                                    |
| ----------------------- | ------------------------------------------------------- | --------------------------------------------------------------- | ------------------------------------------ |
| `better_auth_secret`    | Signer les sessions, chiffrer le secret TOTP            | Sessions et TOTP illisibles : accès d'urgence puis nouveau TOTP | Jamais, sauf compromission (voir plus bas) |
| `sylas_encryption_keys` | Chiffrer les champs sensibles (jetons des connecteurs…) | **Ces champs sont perdus** : reconnecter chaque connecteur      | Rotation (voir plus bas)                   |
| `database_password`     | Mot de passe de PostgreSQL                              | Le redéfinir depuis le conteneur `db`                           | Voir plus bas                              |
| `restic_password`       | Chiffrer le dépôt de sauvegarde                         | **Sauvegardes hors site illisibles**                            | `restic key add` puis `restic key remove`  |
| `storagebox_ssh_key`    | Se connecter à la Storage Box                           | Nouvelle clé, à ajouter dans la console Hetzner                 | Idem                                       |
| `vapid_private_key`     | Signer les notifications push                           | Chaque appareil doit se réabonner                               | Nouvelle paire, réabonner les appareils    |
| `sylas_setup_token`     | Écran d'installation (une seule fois)                   | Aucun effet : le vider après l'installation                     | —                                          |

Ailleurs dans Bitwarden : le mot de passe de SYLAS, les **10 codes de récupération TOTP**, la clé du dossier chiffré du NAS, le compte Hetzner, le compte administrateur du NAS et d'Uptime Kuma, le jeton GitHub de lecture.

## Secrets saisis dans SYLAS (lot 1)

Ils ne sont pas des fichiers : SYLAS les garde **chiffrés en base** (`sylas_encryption_keys`, contexte propre à chaque connecteur) ou n'en garde que l'empreinte. Une copie dans Bitwarden suffit pour les ressaisir.

| Secret                                    | Où il est saisi                                           | Si on le perd ou s'il fuit                                                                    |
| ----------------------------------------- | --------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Mot de passe d'application Apple (iCloud) | Réglages › Agenda                                         | Le révoquer sur appleid.apple.com, en créer un autre ([runbook](connecter-apple-calendar.md)) |
| Lien d'abonnement Powerchair Manager      | Réglages › Agenda                                         | Régénérer le lien dans PCM, le recoller dans SYLAS                                            |
| Jetons de capture (Raccourcis iOS)        | Réglages › Raccourcis iOS (empreinte seulement)           | Révoquer le jeton, en créer un nouveau ([runbook](raccourci-siri.md))                         |
| Secret de l'intégration Notion (import)   | Jamais en base : `NOTION_TOKEN_FILE` le temps de l'import | Révoquer l'intégration dans Notion ([runbook](importer-depuis-notion.md))                     |

## Changer la clé de chiffrement (rotation)

1. Générer une clé : `docker compose run --rm --no-deps worker node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"`.
2. La mettre **en tête** du fichier `sylas_encryption_keys` : `k2027-01:<nouvelle>,k2026-10:<ancienne>`.
3. `docker compose up -d web worker`. Les nouveaux chiffrés utilisent la nouvelle clé ; les anciens restent lisibles.
4. Re-chiffrer les anciens (outil prévu avec le premier connecteur réel, lot 1), puis retirer l'ancienne clé du fichier.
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
