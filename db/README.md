# `db` — base de données PostgreSQL 18

Le schéma de SYLAS est entièrement décrit par les migrations SQL de `migrations/`, appliquées dans l'ordre par `npm run db:migrate` (service `migrate` sur le NAS). Pas d'ORM ([ADR 0003](../docs/decisions/0003-postgresql-sans-orm.md)).

| Migration                         | Contenu                                                                                                                                                                         |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0001_foundation.sql`             | Garde UTF-8, extensions `pg_trgm` et `unaccent`, `f_unaccent`, configuration de recherche `sylas_fr`, fonctions `set_updated_at` et `forbid_change`, repère `platform_metadata` |
| `0002_auth.sql`                   | Tables de Better Auth (schéma exact généré puis figé) + index `user_single_owner`                                                                                               |
| `0003_contexts_items_links.sql`   | Contextes (7 de départ), éléments universels avec vecteur de recherche, liens entre éléments                                                                                    |
| `0004_journals.sql`               | Journal d'événements (`tx_id`, immuable, NOTIFY), curseurs des consommateurs, journal d'audit en ajout seul                                                                     |
| `0005_notifications.sql`          | Notifications (dédoublonnage des alertes non lues), abonnements push                                                                                                            |
| `0006_connectors.sql`             | Connecteurs (secrets chiffrés, état, curseur) et historique des synchronisations                                                                                                |
| `0007_modules_health_backups.sql` | Interrupteurs des modules, santé du système, battements du worker, historique des sauvegardes                                                                                   |
| `0008_tasks.sql`                  | Lot 1 : tâches, projets, catégories, modèles de préparation, échéances récurrentes, jetons de capture                                                                           |
| `0009_calendar.sql`               | Lot 1 : calendriers, événements (objet iCalendar gardé tel quel), occurrences, boîte d'envoi vers Apple Calendar                                                                |
| `0010_ai_assistant.sql`           | Lot 2 : réglages et appels de l'IA (sans contenu), conversations de l'assistant, propositions, textes de SYLAS ; portée des jetons de capture (« assistant »)                   |
| `0011_mail.sql`                   | Lot 2 : applications OAuth, archive des mails, tri, brouillons, boîte d'envoi, colis                                                                                            |
| `0012_automations.sql`            | Lot 2 : règles du centre d'automatisations et leur journal                                                                                                                      |
| `0013_hub.sql`                    | Lot 2 : tâches, demandes, indicateurs et fermetures du méga hub ; activité GitHub                                                                                               |

## Règles (vérifiées par le migrateur, les tests et la CI)

1. **Une migration appliquée ne se modifie jamais.** Le migrateur enregistre l'empreinte SHA-256 de chaque fichier et refuse de continuer si elle change. On corrige avec une **nouvelle** migration : `npm run db:new sujet`.
2. Nom : `AAAAMMJJHHMM_sujet_en_minuscules.sql`, l'heure UTC de création, posée par `npm run db:new sujet` ([ADR 0054](../docs/decisions/0054-noms-de-migrations-horodates.md)). Deux agents qui créent une migration en même temps sur deux branches ne prennent pas le même nom, sans rien réserver. Les numéros à quatre chiffres (`0001` à `0066`) sont l'historique : ils passent avant les noms horodatés et on n'en crée plus. Seuls `0059_liens_messages`, `0060_messages_partages` et `0061_passerelle_messages` partagent leur numéro avec une migration de `main` (appliquées en production le 18/12 sous ces noms, ils les gardent) ; et la paire `202612250949_contacts_operations_proches` / `202612250949_sante_frequence_cardiaque`, publiée ainsi le 25/12. Pour l'éviter, laisser la CI de `main` finir entre deux fusions qui ajoutent une migration. Le migrateur applique ce qui manque, par nom, et refuse deux fichiers de même nom.
3. Pas de `BEGIN` / `COMMIT` dans un fichier : toutes les migrations en attente passent dans **une seule transaction** (tout ou rien), sous verrou consultatif.
4. Chaque fichier commence par un commentaire : ce qu'il fait et pourquoi. Chaque colonne non évidente a son commentaire.
5. Les contraintes vivent dans la base (CHECK, clés étrangères, index uniques, triggers) : elles protègent les données même si le code se trompe.
6. Tables de Better Auth : jamais créées ou modifiées par Better Auth lui-même. Après une mise à jour : `npm run db:check-auth` ; s'il signale un écart, recopier le SQL proposé dans une nouvelle migration.
7. Les extensions (`vector`, `pg_trgm`, `unaccent`) suivent la version fournie par l'image : après les migrations, le migrateur passe `ALTER EXTENSION … UPDATE` quand la base est en retard (`updateExtensions`). Ce n'est pas une migration : il doit tourner à chaque déploiement, après chaque nouvelle image.

## Base locale et encodage

La base doit être en **UTF-8 avec la locale `builtin` (`C.UTF-8`)** : `npm run db:local`, `docker compose up -d` (racine) et `deploy/compose.yaml` la créent ainsi. Avec une autre locale, la recherche en français coupe les mots accentués ; la migration 0001 refuse une base qui n'est pas en UTF-8.

Commandes utiles :

```bash
npm run db:status                          # état de chaque migration
psql "$DATABASE_URL" -c '\dt'              # tables (si psql est installé)
```

## Plusieurs agents, plusieurs branches

- Avant de fusionner, la CI lance `npm run db:check -- origin/main` : aucune migration de `main` modifiée, renommée ou supprimée ; les nouvelles horodatées, plus récentes que la dernière de `main`, pas dans le futur ; aucun doublon. À lancer aussi en local avant d'ouvrir une pull request.
- Si `main` a reçu entre-temps une migration plus récente que celle de la branche, `db:check` échoue : recréer la migration de la branche avec `npm run db:new` (nouveau nom, même contenu) **tant qu'elle n'a été appliquée nulle part** ailleurs qu'en local. Une base locale qui l'a déjà reçue se recrée (`npm run db:local`).
- Une migration appliquée en production ne se renomme jamais, ne se modifie jamais, et on ne supprime ni table ni donnée pour régler un conflit de noms.
- Ancienne image après une nouvelle migration : son migrateur ignore les migrations qu'il ne connaît pas (il les signale) et ne rejoue rien de ce qui est déjà enregistré. Ne jamais déployer la copie de travail `~/Sylas-fusion-54bf989` de Codex : elle renomme les trois migrations Messages (0061 à 0063) et réécrirait l'historique de la production.
