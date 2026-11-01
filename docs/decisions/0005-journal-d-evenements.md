# 0005 — Journal d'événements et journal d'audit

- **Date** : 2026-10-31
- **Statut** : Acceptée
- **Lot** : 00

## Contexte

Les automatisations (lot 2 : mail → tâche, préparation des événements, trophées…), les notifications push et l'assistant doivent réagir à **tout** ce qui change, sans rien rater ni rien inventer. Séparément, la sécurité exige de savoir qui a fait quoi : connexions, réglages, et plus tard chaque appel à Claude et chaque action envoyée hors de SYLAS.

## Décision

**Journal d'événements (`events`)**

- Chaque modification émet un événement (`emitEvent`) **dans la même transaction** : pas de changement sans événement, pas d'événement sans changement.
- Types nommés `domaine.verbe_au_passe`, chacun avec un schéma Zod (`src/lib/events/catalog.ts`). Un type ne change jamais de sens : on en crée un nouveau.
- Les charges utiles décrivent ce qui s'est passé, **jamais le contenu** (pas de titre, pas de donnée personnelle) : le journal est conservé pour toujours, le contenu se lit par jointure et disparaît avec l'élément.
- Les événements ne se modifient pas (trigger `events_immutable`).
- Lecture par des **consommateurs** à curseur (`event_cursors`) : ordre `(tx_id, id)`, uniquement derrière la plus vieille transaction encore ouverte (`pg_snapshot_xmin`). Un événement validé en retard par une transaction lente n'est **jamais** sauté. Garantie « au moins une fois », consommateurs idempotents.
- Réveil immédiat du worker par `NOTIFY sylas_events` au COMMIT ; la lecture périodique reste la garantie.

**Journal d'audit (`audit_log`)**

- Qui (`owner`, `system`, `worker`, `ai`, `connector:…`, `automation:…`), quoi (action `domaine.verbe_au_passe` du catalogue), sur quoi, d'où (adresse, navigateur).
- **Ajout seul** : PostgreSQL refuse `UPDATE`, `DELETE` et `TRUNCATE`.
- Jamais de secret ni de contenu sensible dans `details`.

## Conséquences

- Le moteur d'automatisations du lot 2 se branche sans toucher aux modules.
- Une transaction longue retarde la lecture du journal (synchronisations de connecteurs limitées à 5 minutes).
- Le journal grossit sans fin : quelques millions de lignes restent légères pour PostgreSQL ; une archive pourra être ajoutée si besoin, jamais une suppression silencieuse.

## Alternatives écartées

- Curseur « id > dernier lu » : saute les événements des transactions lentes (démontré par le test d'intégration).
- File de messages externe (Redis, RabbitMQ, NATS) : un service de plus, et la cohérence avec la base se perdrait.
- Événements écrits après la transaction : risque de changements sans événement en cas de panne.
