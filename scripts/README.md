# `scripts` — worker et outils d'exploitation

Exécutés par **tsx** (TypeScript sans compilation), en local par `npm run …` et sur le NAS dans l'image `worker`. Ils n'utilisent que le cœur (`src/lib`, `src/domains`, `src/connectors`, `src/automations`), jamais Next.js.

| Script                 | Commande                           | Rôle                                                                                                                                                                                                                                                                                                                                   |
| ---------------------- | ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `worker.ts`            | `npm run worker`                   | Processus de fond : battement de cœur, santé du système, connecteurs (envoi puis lecture), boîtes d'envoi (agenda, mails, méga hub ; 30 s + réveil LISTEN), tri des mails (2 min + réveil), centre d'automatisations (journal + règles programmées), occurrences (quotidien), notifications push, ménage ; arrêt propre sur SIGTERM    |
| `migrate.ts`           | `npm run db:migrate` / `db:status` | Applique les migrations / affiche leur état (service `migrate` sur le NAS)                                                                                                                                                                                                                                                             |
| `new-migration.ts`     | `npm run db:new <sujet>`           | Crée le prochain fichier `db/migrations/NNNN_sujet.sql`                                                                                                                                                                                                                                                                                |
| `check-auth-schema.ts` | `npm run db:check-auth`            | Compare le schéma avec ce qu'attend Better Auth (après une mise à jour)                                                                                                                                                                                                                                                                |
| `local-db.mjs`         | `npm run db:local`                 | PostgreSQL 18 embarqué pour le développement (UTF-8, locale builtin), bases `sylas` et `sylas_test`                                                                                                                                                                                                                                    |
| `demo-seed.ts`         | `npm run demo:seed`                | Données fictives : éléments, liens, agenda de démonstration (connecteur coupé), projet et tâches dans toutes les vues ; lot 2 : boîte mail de démonstration (mails triés, colis, demande Prêt), application de démo du méga hub, briefing, digest, conversation et proposition, règles ; rejouable sans doublon ; refuse la production |
| `ai-eval.ts`           | `npm run ai:eval -- …`             | Jeu de test du tri contre la vraie API Claude (coût : quelques centimes) ; `--avec-corrections`, `--cas`, `--limite`, `--details` ; code de sortie 1 sous un seuil ([runbook](../docs/runbooks/cle-claude-et-budget.md))                                                                                                               |
| `import-notion.ts`     | `npm run import:notion -- …`       | Import Notion en lecture seule, essai par défaut, `--appliquer` pour écrire ([runbook](../docs/runbooks/importer-depuis-notion.md))                                                                                                                                                                                                    |
| `generate-keys.ts`     | `npm run keys:generate`            | Secrets neufs ; `-- --files <dossier>` écrit un fichier par secret (NAS)                                                                                                                                                                                                                                                               |
| `owner-status.ts`      | `npm run owner:status`             | État du compte (TOTP, passkeys, sessions, dernières connexions), sans rien modifier                                                                                                                                                                                                                                                    |
| `owner-recovery.ts`    | `npm run owner:recovery`           | Accès d'urgence, console du NAS uniquement ([runbook](../docs/runbooks/acces-d-urgence.md))                                                                                                                                                                                                                                            |
| `serve-standalone.mjs` | `npm start`                        | Lance le serveur autonome de Next.js comme l'image Docker                                                                                                                                                                                                                                                                              |
| `ci-annotate.sh`       | CI                                 | Recopie la fin d'une commande en échec en annotations de la pull request                                                                                                                                                                                                                                                               |

## Sur le NAS

```bash
cd deploy
docker compose run --rm worker npm run owner:status
docker compose run --rm worker npm run ai:eval -- --avec-corrections
docker compose run --rm migrate node --import tsx scripts/migrate.ts --status
```

## Règles

- Un script lit sa configuration par `src/lib/env.ts` (messages clairs si une variable manque).
- Un script qui modifie des données sensibles exige une option explicite (`--confirmer`).
- Les scripts locaux chargent `.env.local` s'il existe (`--env-file-if-exists`).
