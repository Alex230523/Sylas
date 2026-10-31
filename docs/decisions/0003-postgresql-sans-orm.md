# 0003 — PostgreSQL 18 sans ORM, migrations SQL numérotées

- **Date** : 2026-10-31
- **Statut** : Acceptée
- **Lot** : 00

## Contexte

Une seule base doit être la source de vérité de toute une vie de données, pendant des décennies. Elle doit rester lisible et réparable sans l'application, et offrir la recherche en français, les liens, le JSON et plus tard la recherche « par le sens ».

## Décision

- **PostgreSQL 18** (image `pgvector/pgvector`, pour le lot 7), pilote **`pg`**, requêtes SQL écrites à la main et **toujours paramétrées**. Pas d'ORM.
- **Migrations SQL numérotées** (`db/migrations/NNNN_sujet.sql`), appliquées par `src/lib/db/migrations.ts` :
  - une migration appliquée ne se modifie jamais (empreinte SHA-256 vérifiée) ;
  - toutes les migrations en attente passent dans une seule transaction ;
  - un verrou consultatif empêche deux migrateurs simultanés.
- La base est créée en **UTF-8 avec la locale `builtin` (`C.UTF-8`)**, partout (développement, CI, NAS) ; la migration 0001 refuse une base mal encodée.
- Recherche : configuration `sylas_fr` (`unaccent` puis racines françaises) + trigrammes (`pg_trgm`).
- Les contraintes vivent **aussi** dans la base (CHECK, clés étrangères, index uniques, triggers d'immuabilité) : une erreur de code ne peut pas corrompre les données.

## Conséquences

- Le schéma se lit directement dans `db/migrations` ; un `pg_dump` suffit à tout sauvegarder.
- Le code SQL est plus long qu'avec un ORM, mais explicite et sans surprise de performance.
- Les tables de Better Auth sont créées par une migration SYLAS (jamais par Better Auth lui-même) ; `npm run db:check-auth` signale tout écart après une mise à jour.

## Alternatives écartées

- Prisma, Drizzle : couche supplémentaire qui vieillit, migrations générées moins lisibles, contraintes avancées (triggers, index partiels, `tsvector` générés) mal couvertes.
- SQLite : pas de LISTEN/NOTIFY, de pgvector ni de multi-processus aussi solide.
- Locale `libc` du système : dépend de l'image et coupe les mots accentués quand elle vaut `C`.
