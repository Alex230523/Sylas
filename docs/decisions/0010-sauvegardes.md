# 0010 — Sauvegardes 3-2-1 avec test de restauration automatique

- **Date** : 2026-10-31
- **Statut** : Acceptée ; complétée par [0043](0043-profils-de-deploiement.md) le 2026-12-15 (sauvegarde hors site vers le Google Drive d'Alex en attendant le NAS)
- **Lot** : 00

## Contexte

« Une sauvegarde jamais restaurée ne compte pas. » Le NAS peut mourir, brûler ou être volé ; un disque peut se corrompre ; une erreur peut effacer des données.

## Décision

- **Trois copies, deux supports, une hors site** : la base sur le NAS (RAID 1), des dumps locaux de 7 jours, une copie **chiffrée** hors site.
- Service `backup` (`deploy/backup`), basé sur la même image que la base (mêmes versions, mêmes extensions) :
  - chaque nuit à 3 h 17 : `pg_dump` (format custom non compressé), relecture du dump, envoi avec **restic** vers une **Hetzner Storage Box** (SFTP, port 23, Union européenne) ; rétention restic 7 jours / 8 semaines / 24 mois / 10 ans, appliquée le dimanche ;
  - le 1er de chaque mois à 4 h 47 : **test de restauration automatique** — vérification de 5 % des données du dépôt, récupération du dernier dump depuis restic, restauration dans un PostgreSQL **jetable**, contrôles (repère du socle, migrations, tables, recherche française) ;
  - chaque exécution est enregistrée dans `backup_runs`.
- La **santé du système** alerte (notification push) si la dernière sauvegarde a échoué, si la dernière réussie date de plus de 26 h, ou si aucun test de restauration n'a réussi depuis 100 jours.
- Chaque trimestre, Alex fait une **restauration complète sur une machine vierge** ([runbook](../runbooks/tester-la-restauration.md)).
- La CI exécute une sauvegarde et un test de restauration complets à chaque pull request (dépôt restic local).
- Les secrets ne sont **pas** dans la sauvegarde : ils sont dans Bitwarden ([ADR 0007](0007-secrets-et-chiffrement.md)).

## Conséquences

- Coût : environ 3,90 € TVAC par mois (Storage Box BX11, 1 To).
- Pour restaurer, il faut : la phrase de passe restic, les secrets de SYLAS et l'accès à la Storage Box — tous dans Bitwarden.
- Les fichiers des modules futurs (documents, photos) s'ajouteront via `BACKUP_EXTRA_PATHS` ou leurs propres outils (Immich, Paperless).

## Alternatives écartées

- Snapshots du NAS seuls : même machine, même lieu.
- Sauvegarde cloud du fabricant : services cloud UGREEN désactivés par principe.
- Dump compressé par `pg_dump` : restic compresse et déduplique mieux un dump brut.
