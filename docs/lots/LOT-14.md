# Lot 14 — Cloud-lite (SYLAS sans NAS)

- **Branche** : `lot-14-cloud-lite`
- **Livré le** : 15 décembre 2026, pour recette
- **Modules** : déploiement, sauvegardes
- **Demande d'Alex** : faire tourner SYLAS avant l'achat du NAS — d'abord en local sur son Mac (un portable), puis sur un serveur Hetzner CX23, puis sur le NAS ; sauvegardes hors site sur Google Drive ([MASTERPLAN.md](../MASTERPLAN.md)).
- **Décision** : [ADR 0043](../decisions/0043-profils-de-deploiement.md), mise en œuvre ici.

## Périmètre livré

| Fonction                                                                                                  | Où                                                                                                                                                 |
| --------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Une base Compose commune ; une surcharge par hôte, choisie par `COMPOSE_FILE` dans `deploy/.env`          | `deploy/compose.yaml`, `deploy/.env.example`                                                                                                       |
| Profil local (Mac) : Tailscale en espace utilisateur, sans `/dev/net/tun` ni `NET_ADMIN`                  | `deploy/compose.local.yaml`                                                                                                                        |
| Profil Cloud-lite (serveur 4 Go) : plafond de mémoire pour chaque service                                 | `deploy/compose.cloud-lite.yaml`                                                                                                                   |
| Sauvegarde restic sur Google Drive par rclone ; la Storage Box reste possible                             | `deploy/backup/Dockerfile`, `deploy/backup/entrypoint.sh`                                                                                          |
| Secret `rclone_config` (créé vide par `npm run keys:generate`), refus de démarrer s'il manque pour rclone | `deploy/compose.yaml`, `scripts/generate-keys.ts`                                                                                                  |
| Installer sur le Mac, sur un serveur ; sauvegarde Google Drive ; changer d'hôte                           | `docs/runbooks/installer-sur-le-mac.md`, `installer-sur-un-serveur.md`, `sauvegarde-google-drive.md`, `changer-d-hote.md` (ex-`changer-de-nas.md`) |

## Données

Aucune migration, aucun événement nouveau. La table `backup_runs` reçoit les sauvegardes faites par rclone comme les autres.

## Sécurité

- Aucun port ouvert sur aucun hôte : le Mac et le serveur passent par Tailscale ; le serveur a un pare-feu Hetzner sans règle entrante.
- Le jeton Google de rclone a la portée `drive.file` (rclone ne voit que les fichiers qu'il a créés) ; le dépôt reste chiffré par restic, Google ne lit rien.
- `rclone_config` est un secret Docker, copié au premier démarrage dans le volume des sauvegardes (rclone y réécrit le jeton quand il le rafraîchit), jamais dans les logs.

## Coûts

- Mac : 0 €. Google Drive : 0 € dans les 15 Go gratuits.
- Serveur CX23 : 7,25 € TTC par mois (prix du 15/12/2026), à saisir dans Réglages › Budget › Coûts fixes. Le commander reste la décision d'Alex.

## Limites

- Non vérifié ici (pas de démon Docker dans l'environnement de développement) : que Tailscale en espace utilisateur sur Docker Desktop pour Mac remette bien les connexions entrantes à Caddy. La CI construit les images ; la recette d'Alex le tranche, et le runbook dit comment revenir en arrière.
- Le Mac est un portable : SYLAS s'arrête quand il dort. Le profil local sert aux recettes, pas à l'usage de tous les jours.
- Les plafonds de mémoire du profil Cloud-lite sont estimés ; ils se mesurent pendant la première semaine sur le serveur. Ce sont des maximums, pas des réservations : les services de tous les jours tiennent dans 4 Go, mais Immich, Paperless et Home Assistant ne tournent pas sur ce profil : ils attendent le NAS.

## Retour arrière

Retirer `COMPOSE_FILE` de `.env` rend la pile du NAS ; remettre `RESTIC_REPOSITORY=sftp:storagebox:/sylas` rend la Storage Box. Rien n'est supprimé.
