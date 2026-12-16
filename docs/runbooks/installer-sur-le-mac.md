# Installer SYLAS sur le Mac (profil Local)

Pour le lot 14 : faire tourner SYLAS sur le Mac d'Alex et brancher les **vrais comptes** pour les recettes, sans rien payer ([ADR 0043](../decisions/0043-profils-de-deploiement.md)). Durée : une heure environ. À la fin : SYLAS joignable sur `https://sylas.<tailnet>.ts.net` depuis l'iPhone et le Mac (Tailscale actif), compte créé, sauvegarde sur Google Drive réussie.

> **À savoir** : le Mac est un portable. Quand l'écran se ferme ou que le Mac dort, SYLAS s'arrête (synchros, automatisations, briefing). Au réveil, il rattrape. Pour l'usage de tous les jours et les proches : [installer-sur-un-serveur.md](installer-sur-un-serveur.md).

## 0. Préparer le Mac (une fois)

1. **FileVault activé** (Réglages Système › Confidentialité et sécurité) : les données de SYLAS seront sur ce disque.
2. **Docker Desktop** ([docker.com](https://www.docker.com/products/docker-desktop/)), gratuit pour un usage personnel. Réglages › Resources : au moins **4 Go** de mémoire pour Docker. Puis, dans le Terminal, vérifier `docker --version`. Si « command not found » : `echo 'export PATH="$HOME/.docker/bin:$PATH"' >> ~/.zprofile` (ou `~/.bash_profile` si le Terminal est en bash), fermer et rouvrir le Terminal.
3. **De la place** : au moins **30 Go libres** sur le disque. Construire les images en demande une dizaine, et un disque plein ne le dit pas : la construction échoue sur « read-only file system ». Après avoir libéré de la place, quitter et relancer Docker Desktop.
4. **Tailscale** déjà installé sur le Mac et l'iPhone. Console Tailscale › **DNS** : **MagicDNS** et **HTTPS Certificates** activés ; noter le nom du tailnet. Console › Settings › **Keys** : une clé d'authentification à usage unique.
5. **Accès au dépôt** pour les mises à jour : il est public depuis le 16/12/2026, `git pull` n'a besoin de rien. S'il redevient privé : `brew install gh`, puis `gh auth login` (GitHub.com, HTTPS, navigateur) et `gh auth setup-git` ; sans cela, `git pull` demande un mot de passe que GitHub refuse.
6. Facultatif, pour que SYLAS tourne écran éteint : Réglages Système › Batterie › Options › « Empêcher la suspension automatique sur secteur lorsque l'écran est éteint ».

## 1. Récupérer le code

```bash
mkdir -p ~/SYLAS && cd ~/SYLAS
git clone https://github.com/Alex230523/Sylas.git app
cd app/deploy
```

## 2. Configurer

```bash
cp .env.example .env
chmod 600 .env
open -e .env
```

- Décommenter `COMPOSE_FILE=compose.yaml:compose.local.yaml`.
- `SYLAS_DOMAIN=sylas.<tailnet>.ts.net`, `TS_AUTHKEY=` la clé de l'étape 0.4, `VAPID_SUBJECT=mailto:` ta propre adresse.
- Sauvegarde : `RESTIC_REPOSITORY=rclone:gdrive:sylas-sauvegardes` (étape 4).
- Laisser `COMPOSE_PROFILES` commenté pour commencer ; ajouter `finances` au moment de la recette du lot 4. Le profil `notes` (service d'empreintes) peut ne pas exister pour les puces Apple : le laisser coupé, la recherche par mots marche sans.

## 3. Construire, puis créer les secrets

```bash
docker compose build
mkdir -m 700 secrets
docker run --rm -v "$PWD/secrets:/out" sylas-worker:local node --import tsx scripts/generate-keys.ts --files /out
touch secrets/storagebox_ssh_key    # inutilisé avec Google Drive, mais attendu par Docker
chmod 644 secrets/*                  # les conteneurs ne tournent pas en root : ils doivent pouvoir lire
```

Le dossier `secrets/` reste en 700 : personne d'autre que toi n'y entre, même si les fichiers sont lisibles.

Recopier la ligne `VAPID_PUBLIC_KEY=…` affichée dans `.env`. **Copier chaque fichier de `secrets/` dans Bitwarden** ([cles-et-secrets.md](cles-et-secrets.md)) : sans eux, une sauvegarde ne se restaure pas.

## 4. Sauvegarde sur Google Drive

Suivre [sauvegarde-google-drive.md](sauvegarde-google-drive.md), étapes 1 à 3.

## 5. Démarrer

```bash
docker compose up -d
docker compose ps                     # tout « running » ; migrate « exited (0) »
docker compose logs -f migrate web    # Ctrl+C pour quitter
```

La machine **sylas** apparaît dans la console Tailscale. Vider alors `TS_AUTHKEY=` dans `.env`.

## 6. Créer le compte, puis fermer l'installation

Comme sur le NAS : [installer-sur-le-nas.md](installer-sur-le-nas.md), étapes 8 et 9 (Safari sur l'iPhone, jeton `cat secrets/sylas_setup_token`, second facteur, passkey, PWA, notifications). Le compte créé, vider le jeton :

```bash
: > secrets/sylas_setup_token && docker compose up -d web
```

Dans Réglages › Sécurité, les sessions montrent l'adresse `127.0.0.1` : c'est normal sur le Mac, où Tailscale tourne dans un conteneur (mode « espace utilisateur ») et passe la connexion à Caddy en local.

## 7. Première sauvegarde et premier test

[sauvegarde-google-drive.md](sauvegarde-google-drive.md), étape 4. Puis Réglages › Budget : rien à ajouter tant que SYLAS tourne sur le Mac (0 € de coûts fixes).

## 8. Les recettes avec les vrais comptes

Dans l'ordre, une par lot, en cochant `docs/recette/VERIFICATION-XX.md` (les étapes « sur le NAS » valent ici pour le Mac) : 00 (socle), 01 (Apple Calendar, Notion), 02 (clé Claude, Gmail, Outlook, méga hub), 03 (contacts iCloud, santé), 04 (Actual et la banque), 05 (Apple Santé, Strava), puis 06 à 13. Les parties qui demandent Immich, Paperless ou Home Assistant attendent le NAS : les noter « reportées ». Mesurer la mémoire après une semaine : `docker stats --no-stream`.

## Mettre à jour

Après la fusion de pull requests sur GitHub (rien ne se met à jour tout seul, exprès) :

```bash
~/SYLAS/app/deploy/mettre-a-jour.sh
```

Le script vérifie Docker et la place libre, récupère `main`, reconstruit, redémarre et affiche le journal des migrations. Détail et retour arrière : [mises-a-jour.md](mises-a-jour.md).

## En cas de problème

| Symptôme                                       | Piste                                                                                                                                                                                   |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sylas.<tailnet>.ts.net` ne répond pas         | Le Mac dort ? `docker compose logs tailscale caddy`. Essayer sans la surcharge locale (`COMPOSE_FILE=compose.yaml`) : Tailscale en mode noyau, si Docker Desktop fournit `/dev/net/tun` |
| `secret … not found` au démarrage              | Un fichier manque dans `secrets/` (étape 3)                                                                                                                                             |
| Une image ne démarre pas sur le Mac            | Image sans version pour les puces Apple : couper le profil concerné dans `COMPOSE_PROFILES`                                                                                             |
| Plus de place sur le disque                    | Docker Desktop › Troubleshoot › « Clean / Purge data » efface TOUT : faire d'abord une sauvegarde                                                                                       |
| `docker: command not found`                    | Docker Desktop n'est pas ouvert, ou le Terminal ne connaît pas `~/.docker/bin` : étape 0.2                                                                                              |
| « read-only file system » à la construction    | Disque plein : libérer de la place (étape 0.3), quitter et relancer Docker Desktop                                                                                                      |
| `permission denied` sur un secret au démarrage | `chmod 644 secrets/*` (étape 3), dans le Terminal du Mac                                                                                                                                |
| Sauvegarde en échec après une semaine          | Jeton Google expiré (application restée « en test ») : [sauvegarde-google-drive.md](sauvegarde-google-drive.md#si-lapplication-reste-en-test)                                           |

Passer ensuite sur un serveur ou sur le NAS : [changer-d-hote.md](changer-d-hote.md).
