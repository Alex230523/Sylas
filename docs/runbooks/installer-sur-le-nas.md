# Installer SYLAS sur le NAS

Durée : environ une heure la première fois. À la fin : SYLAS joignable sur `https://sylas.<tailnet>.ts.net` depuis l'iPhone et le Mac (Tailscale actif), compte créé avec passkey et TOTP, sauvegarde et test de restauration réussis.

## 0. Préparer le NAS (une fois)

1. UGOS Pro à jour. Compte administrateur **personnel** avec double authentification ; aucun compte partagé.
2. Créer un dossier partagé **chiffré** `sylas` (Panneau de configuration › Dossiers partagés › Chiffrer). Le monter au démarrage avec la clé gardée dans Bitwarden.
3. Désactiver l'accès à distance du fabricant (UGREENlink) et les services cloud. Sur la box : aucune redirection de port, UPnP coupé.
4. Installer **Docker** depuis le centre d'applications ; activer **SSH** (Panneau de configuration › Terminal) pour l'administrateur.
5. Brancher le NAS en Ethernet, sur onduleur, avec l'étiquette « ne pas débrancher ».

## 1. Tailscale (une fois)

1. Compte Tailscale avec double authentification ; installer l'app sur l'iPhone et le Mac.
2. Console Tailscale › **DNS** : activer **MagicDNS** et **HTTPS Certificates**. Noter le nom du tailnet (ex. `tail1234.ts.net`).
3. Console › Settings › **Keys** : créer une clé d'authentification (à usage unique, non éphémère). Elle ne sert qu'au premier démarrage.

## 2. Récupérer le code

En SSH sur le NAS, dans le dossier chiffré (adapter le chemin du volume) :

```bash
cd /volume1/sylas
git clone https://github.com/Alex230523/Sylas.git app
cd app/deploy
```

Le dépôt est public depuis le 16/12/2026 : le clone ne demande rien. S'il redevient privé, utiliser un jeton GitHub **à lecture seule** limité à ce dépôt (Settings › Developer settings › Fine-grained tokens › Contents: Read). Si `git` manque sur le NAS : `docker run --rm -it -v "$PWD":/git alpine/git clone https://github.com/Alex230523/Sylas.git app`.

## 3. Configurer

```bash
cp .env.example .env
chmod 600 .env
nano .env
```

Renseigner : `SYLAS_DOMAIN` (`sylas.<tailnet>.ts.net`), `TS_AUTHKEY`, `VAPID_SUBJECT` (ta propre adresse), `STORAGEBOX_USER`, `STORAGEBOX_HOST`. Chaque ligne est expliquée dans le fichier.

## 4. Construire les images

```bash
docker compose build
```

Quelques minutes : l'application web, le worker et l'image de sauvegarde sont construits **sur le NAS**, depuis le code.

## 5. Créer les secrets

```bash
mkdir -m 700 secrets
docker run --rm --user "$(id -u):$(id -g)" -v "$PWD/secrets:/out" sylas-worker:local \
  node --import tsx scripts/generate-keys.ts --files /out
ssh-keygen -t ed25519 -N "" -C sylas-backup -f secrets/storagebox_ssh_key
```

1. Recopier la ligne `VAPID_PUBLIC_KEY=…` affichée dans `.env`.
2. **Copier chaque fichier de `secrets/` dans Bitwarden** (une note sécurisée « SYLAS — secrets du NAS ») : sans eux, une sauvegarde ne se restaure pas entièrement. Détail : [cles-et-secrets.md](cles-et-secrets.md).

## 6. Storage Box Hetzner (sauvegarde hors site)

> Si la sauvegarde va sur Google Drive (choix d'Alex, lot 14), sauter cette étape : suivre [sauvegarde-google-drive.md](sauvegarde-google-drive.md) et garder la même valeur `RESTIC_REPOSITORY=rclone:gdrive:sylas-sauvegardes` que sur l'hôte précédent.

1. Commander une **Storage Box BX11** (1 To, Union européenne). Dans la console Hetzner : activer **SSH** et **SFTP**.
2. Ajouter la clé publique : `cat secrets/storagebox_ssh_key.pub`, à coller dans la console (SSH keys) ou :
   ```bash
   ssh-copy-id -p 23 -s -i secrets/storagebox_ssh_key.pub u123456@u123456.your-storagebox.de
   ```
3. `RESTIC_REPOSITORY=sftp:storagebox:/sylas` reste tel quel dans `.env` (le dépôt sera créé à la première sauvegarde).

## 7. Démarrer

```bash
docker compose up -d
docker compose ps                     # tous « running » ; migrate « exited (0) »
docker compose logs -f migrate web    # Ctrl+C pour quitter
```

Dans la console Tailscale, la machine **sylas** apparaît. Vider alors `TS_AUTHKEY=` dans `.env` (l'identité est gardée dans `data/tailscale`).

## 8. Créer le compte depuis l'iPhone

1. Tailscale actif sur l'iPhone. Ouvrir Safari sur `https://sylas.<tailnet>.ts.net` → écran **Installation**.
2. Jeton d'installation : `cat secrets/sylas_setup_token` sur le NAS. Prénom, email, mot de passe (12 caractères ou plus, rangé dans Bitwarden).
3. **Second facteur** : « Activer le second facteur », scanner le QR code avec l'app d'authentification (Codes de l'iPhone, 1Password…), **ranger les 10 codes de récupération dans Bitwarden**, saisir le code affiché.
4. **Passkey** : « Ajouter une passkey » → Face ID. Recommencer depuis le Mac (Touch ID) pour avoir deux appareils.
5. Safari › Partager › **Sur l'écran d'accueil**, puis ouvrir SYLAS depuis l'icône.
6. Dans la PWA : Réglages › **Notifications** › activer sur cet appareil, puis « Envoyer un test ».

## 9. Fermer l'installation

```bash
: > secrets/sylas_setup_token        # vide le jeton (l'installation est déjà fermée par la base)
docker compose up -d web
```

## 10. Première sauvegarde et premier test de restauration

```bash
docker compose run --rm backup backup.sh manual
docker compose run --rm backup restore-test.sh
```

Les deux finissent par « réussi ». Dans Réglages › **Système** : Sauvegarde et Test de restauration passent au vert (au prochain passage du worker, 5 minutes au plus). Ensuite, tout est automatique : sauvegarde chaque nuit à 3 h 17, test de restauration le 1er du mois.

## 11. Surveillance (Uptime Kuma)

1. Ouvrir `https://sylas.<tailnet>.ts.net:3001`, créer le compte administrateur (Bitwarden).
2. Ajouter une sonde « HTTP(s) – Keyword » sur `https://sylas.<tailnet>.ts.net/api/health`, mot-clé `"worker":"ok"`, toutes les 60 s.
3. Configurer une notification (application Uptime Kuma, ntfy, Telegram…). Rappel : Uptime Kuma tourne sur le NAS, il ne peut pas signaler la panne du NAS lui-même.

## 12. Recette

Suivre la partie « Sur le NAS » de [docs/recette/VERIFICATION-00.md](../recette/VERIFICATION-00.md).

## En cas de problème

| Symptôme                                     | Piste                                                                                         |
| -------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `secret … not found` au démarrage            | Un fichier manque dans `secrets/` (étape 5)                                                   |
| Pas de certificat / page inaccessible        | MagicDNS et HTTPS Certificates activés ? `docker compose logs caddy tailscale`                |
| `/dev/net/tun` introuvable                   | Mettre `TS_USERSPACE: "true"` dans `compose.yaml` (l'audit verra alors 127.0.0.1)             |
| `migrate` en échec                           | `docker compose logs migrate` ; base mal créée → supprimer `data/postgres` avant toute donnée |
| Passkey refusée                              | L'adresse ouverte doit être exactement `https://` + `SYLAS_DOMAIN`                            |
| Sauvegarde : `Permission denied (publickey)` | Clé publique pas encore ajoutée sur la Storage Box (étape 6)                                  |
