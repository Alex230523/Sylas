# Recette du lot 14 — Cloud-lite (SYLAS sans NAS)

## 1. Vérifié automatiquement (15 décembre 2026)

Sur la machine de développement, branche `lot-14-cloud-lite` :

| Contrôle                                      | Commande                                                        | Résultat                                                                                  |
| --------------------------------------------- | --------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Lint, mise en forme, types, tests unitaires   | `npm run check`                                                 | Aucune erreur ; 10 nouveaux tests (`deploy-profiles.test.ts`)                             |
| Les trois piles se composent                  | `docker compose config` avec chaque `COMPOSE_FILE`              | Valides ; surcharges appliquées                                                           |
| Script d'entrée de la sauvegarde              | `bash -n deploy/backup/entrypoint.sh`                           | Sans erreur                                                                               |
| Images, sauvegarde et restauration par rclone | CI, job Docker, étape « Sauvegarde et restauration par rclone » | Voir la pull request : un dossier tient lieu de Google Drive ; configuration vide refusée |
| Dépendances                                   | —                                                               | Aucune nouvelle dépendance npm ; `rclone` ajouté à l'image de sauvegarde (paquet Debian)  |

Ce que les tests prouvent :

- **Profil local** : Tailscale tourne en espace utilisateur, sans périphérique ni capacité réseau.
- **Profil Cloud-lite** : la base, l'application web et le worker ont chacun un plafond de mémoire ; un service qui s'emballe est arrêté seul au lieu de faire tomber le serveur.
- **Google Drive** : une sauvegarde passe par rclone, se restaure, et un `rclone_config` vide arrête le conteneur avec un message qui renvoie au runbook.

## Limites de cette vérification

- Pas de démon Docker ici : rien n'a tourné sur un Mac ni sur un serveur.
- Aucune connexion à un vrai Google Drive.

## 2. À vérifier par Alex

### Sur le Mac ([installer-sur-le-mac.md](../runbooks/installer-sur-le-mac.md))

- [ ] Docker Desktop installé, au moins 4 Go de mémoire.
- [ ] Secrets générés (étape 3 du runbook) et copiés dans Bitwarden.
- [ ] Google Drive ([sauvegarde-google-drive.md](../runbooks/sauvegarde-google-drive.md)) : client OAuth créé, application publiée « En production », `rclone config` fait, `secrets/rclone_config` rempli et copié dans Bitwarden.
- [ ] `docker compose up -d` : tous les services « healthy ».
- [ ] **Tailscale en espace utilisateur** : `https://sylas.<tailnet>.ts.net` s'ouvre depuis l'iPhone (Tailscale actif). Sinon, noter le symptôme et suivre le dépannage du runbook.
- [ ] Compte créé, passkey et TOTP.
- [ ] `docker compose run --rm backup backup.sh manual` puis `restore-test.sh` : les deux « réussi » ; un dossier `sylas-sauvegardes` apparaît dans Google Drive, illisible.
- [ ] Recettes 00 à 13 avec les vrais comptes, dans l'ordre du runbook ; cocher chaque `VERIFICATION-XX.md`.

### Sur le serveur, quand Alex le décide ([installer-sur-un-serveur.md](../runbooks/installer-sur-un-serveur.md))

- [ ] CX23 commandé (7,25 € par mois), pare-feu sans règle entrante, accès SSH seulement par Tailscale.
- [ ] Données reprises du Mac ([changer-d-hote.md](../runbooks/changer-d-hote.md)) ; passkeys toujours valables.
- [ ] Coût fixe saisi dans Réglages › Budget.
- [ ] Après une semaine : `docker stats --no-stream`, aucun service près de son plafond, aucun `OOMKilled`.

Recette signée le : ____________ par : ____________
