# `src/lib` — le socle

Le cœur commun de SYLAS, en **TypeScript pur** : aucune importation de Next.js, React ou `src/server` (ESLint le vérifie, [ADR 0002](../../docs/decisions/0002-coeur-independant.md)). Le web, le worker, les scripts et les tests l'utilisent tous de la même façon.

| Dossier / fichier            | Rôle                                                                                                                                                                                                  |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `env.ts`                     | Lecture et validation de la configuration ; secrets via `NOM_FILE` ; messages qui disent quoi corriger                                                                                                |
| `charts/scale.ts`            | Petits graphiques (ADR 0042) : bornes, graduations rondes, jours d'une période, courbe interrompue après des jours sans mesure, résumé pour un lecteur d'écran                                        |
| `errors.ts`                  | `AppError` (code stable → statut HTTP) et `ConfigError`                                                                                                                                               |
| `logger.ts`                  | Journal technique JSON, secrets masqués                                                                                                                                                               |
| `db/index.ts`                | Pool PostgreSQL, `withTransaction`, `Queryable`, `foreignKeyConstraint` ; colonnes `date` lues en texte AAAA-MM-JJ                                                                                    |
| `db/member-scope.ts`         | `withMemberScope` : une lecture pour un proche, sous le rôle `sylas_member` (lecture seule, Row-Level Security, migration 0041)                                                                       |
| `db/migrations.ts`           | Migrateur (empreintes SHA-256, une transaction, verrou consultatif) ; crée et accorde le rôle des proches (`ensureMemberRole`)                                                                        |
| `crypto/field-encryption.ts` | Chiffrement AES-256-GCM des champs sensibles, trousseau avec rotation, empreintes, comparaison à temps constant                                                                                       |
| `auth/config.ts`             | Better Auth : passkey, TOTP, sessions, limitation des tentatives, audit des connexions                                                                                                                |
| `auth/owner.ts`              | Propriétaire unique : installation, état de la sécurité, connexion récente                                                                                                                            |
| `auth/sign-in-alerts.ts`     | Alerte « connexion depuis un nouvel appareil »                                                                                                                                                        |
| `auth/devices.ts`            | Description lisible d'un navigateur (pur, utilisable côté client)                                                                                                                                     |
| `auth/recovery.ts`           | Accès d'urgence (remise à zéro de la sécurité depuis la console du NAS)                                                                                                                               |
| `audit/audit.ts`             | Journal d'audit en ajout seul, catalogue des actions, auteurs                                                                                                                                         |
| `events/catalog.ts`          | Catalogue des événements (schémas Zod, libellés)                                                                                                                                                      |
| `events/events.ts`           | `emitEvent` (dans la transaction de l'appelant), `listEvents`                                                                                                                                         |
| `events/consume.ts`          | Lecture du journal par un consommateur, dans l'ordre et sans trou                                                                                                                                     |
| `events/listen.ts`           | Réveil par `LISTEN sylas_events`, avec reconnexion                                                                                                                                                    |
| `items/`                     | Éléments universels (`items.ts` : créer, modifier, archiver, rattacher à une source), liens (`links.ts`), catalogues des types et relations                                                           |
| `time.ts`                    | Dates et heures de Bruxelles sans dépendre du fuseau du serveur (changements d'heure compris) — lot 1                                                                                                 |
| `contexts/contexts.ts`       | Contextes : lister, créer, modifier, archiver                                                                                                                                                         |
| `contexts/projects.ts`       | Quelles casquettes sont des projets (plan unique 01) : jamais Couple, Famille, Amis, Foyer, Vacances, Perso, Santé, Sport, Homestead ; espace d'un ancien lien                                        |
| `search/search.ts`           | Recherche ⌘K : plein texte français sans accents + trigrammes                                                                                                                                         |
| `notifications/`             | Notifications (`notify`, dédoublonnage) et Web Push (abonnements, envoi, idempotence)                                                                                                                 |
| `modules/`                   | Catalogue des 20 modules et interrupteurs                                                                                                                                                             |
| `system/health.ts`           | Sondes de la santé du système et alertes aux changements d'état                                                                                                                                       |
| `jobs/scheduler.ts`          | Planificateur du worker                                                                                                                                                                               |
| `patch.ts`                   | `patchOf` : schéma de modification sans valeurs par défaut (un champ absent reste absent) — lot 7                                                                                                     |
| `time-zones.ts`              | Fuseau d'un pays à un seul fuseau (heure d'arrivée d'un vol, plan unique 19) — pur                                                                                                                    |
| `fiche.ts`                   | Fenêtres d'Aujourd'hui (plan unique 18) : la fiche typée, ses références d'adresse (`tache:<id>`…), la fusion avec ce que le fil sait — pur                                                           |
| `hall-band.ts`               | Bandeau Hall of Fame d'Aujourd'hui (plan unique 17) : souvenir d'il y a un an d'abord, puis les plus récents ; étiquettes dorées — pur                                                                |
| `today.ts`                   | Page Aujourd'hui (lot 14B) : moment de la journée, prochaine chose, semaine (conflits, journées chargées, proposition à créneau précis du plan unique 16), bulles des projets, « il y a un an » — pur |
| `today-feed.ts`              | Fil d'Aujourd'hui (plan unique 10) : ligne Maintenant, imminent, passé, simultanéité, adresse de visio, tri — pur                                                                                     |
| `overlaps.ts`                | Chevauchements acceptés (plan unique 15) : clé d'une occurrence et d'une paire, paires qui se chevauchent, gardées ou flexibles — pur                                                                 |
| `qr.ts`                      | Encodeur QR sans dépendance (repris de Parasport Manager), pour le secret TOTP                                                                                                                        |

## Règles

- Chaque fonction reçoit sa connexion (`db: Queryable`) ; `withTransaction` réutilise la transaction d'un client.
- Toute écriture émet son événement dans la même transaction ; toute action sensible écrit dans l'audit.
- Entrées validées par Zod ; erreurs prévues en `AppError`.
- SQL toujours paramétré.
- Chaque fichier commence par un commentaire qui explique son rôle et ses garanties.
- Tests : `tests/unit` pour le pur, `tests/integration` pour ce qui touche la base.
