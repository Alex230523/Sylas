# Architecture

## Vue d'ensemble

```
 iPhone / Mac (app Tailscale active)
        │  HTTPS (certificat *.ts.net), uniquement dans le tailnet
        ▼
 ┌──────────────────────────────── NAS UGREEN (Docker) ─────────────────────────────────┐
 │  tailscale ─ caddy ──► web (Next.js, serveur autonome) ──┐                           │
 │                                                          ▼                           │
 │                         worker (tsx) ─────────────► db (PostgreSQL 18 + pgvector)    │
 │                         migrate (au démarrage) ────────────▲                         │
 │                         backup (cron) ─────────────────────┘── restic ──► Storage Box │
 │                         uptime-kuma                                       (Hetzner)  │
 │  caddy :8010 ──► paperless (profil « documents », lot 3) ──► db (base « paperless ») │
 │  caddy :8020 ──► actual (profil « finances », lot 4) ◄── worker (http://actual:5006) │
 │  caddy :8030 ──► immich (profil « photos », lot 6) ◄── worker, web (vignettes)       │
 │  embeddings (profil « notes », lot 7, sans port) ◄── worker, web (recherche par le sens) │
 │  transcription (profil « vocaux », V7, sans port ni Internet) ◄── worker seul (vocaux) │
 │  traduction (profil « traduction », V7, sans port ni Internet) ◄── web seul (messages) │
 └──────────────────────────────────────────────────────────────────────────────────────┘
        ▲ Le worker va chercher les données (iCloud, Outlook, Gmail, applications du méga hub,
          GitHub, banques, Strava, Immich…) et appelle Claude et Open-Meteo : rien n'entre de
          l'extérieur, aucun port n'est ouvert. Les Raccourcis et Health Auto Export de
          l'iPhone postent par Tailscale, avec un jeton de capture.
```

| Processus                       | Code                                       | Rôle                                                                                                                     |
| ------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| `web`                           | `src/app` + `src/server`                   | Pages, routes API, authentification (Better Auth), PWA                                                                   |
| `worker`                        | `scripts/worker.ts`                        | Battement de cœur, santé, connecteurs et envois, tri des mails, automatisations, notifications push, ménage              |
| `migrate`                       | `scripts/migrate.ts`                       | Applique les migrations en attente puis s'arrête ; web et worker attendent qu'il ait réussi                              |
| `backup`                        | `deploy/backup`                            | Dump nocturne, envoi chiffré (restic), test de restauration mensuel                                                      |
| `db`                            | image pgvector                             | La seule source de vérité (et, à part, la base de Paperless)                                                             |
| `paperless`, `paperless-broker` | image Paperless-ngx, Valkey                | Lot 3, profil `documents` : OCR et classement des factures, contrats, garanties ; SYLAS lui parle par son API            |
| `actual`                        | image Actual Budget                        | Lot 4, profil `finances` : budgets et banques (Enable Banking) ; le worker lit et écrit par `@actual-app/api`            |
| `immich-*`                      | images Immich, Valkey, PostgreSQL d'Immich | Lot 6, profil `photos` : photothèque ; le worker en lit les métadonnées, le web en sert les vignettes (clé côté serveur) |

Déploiement : [deploy/README.md](../deploy/README.md). Décision : [ADR 0009](decisions/0009-hebergement-nas-tailscale.md).

## Couches du code

```
src/app, src/components      Next.js et React : écrans et routes API, sans logique métier
        │
src/server                   Colle : session (requireOwnerPage / requireOwnerApi), runtime partagé,
        │                    outils HTTP (origine, JSON borné, erreurs)
        ▼
src/actions                  La couche d'actions (lot 15) : toute écriture des modules migrés,
        │                    avec son schéma, l'autorisation commune et une transaction
        ▼
src/lib                      Le socle, en TypeScript pur
src/domains                  Les modules métier (lot 1 et suivants)
src/connectors               Les sources externes
src/automations, src/ai      Règles et IA (lot 2)
packages/contrat-sylas       Contrat du méga hub (schémas Zod), copié dans chaque application
        │
        ▼
PostgreSQL (db/migrations)
```

Règle d'or ([ADR 0002](decisions/0002-coeur-independant.md)) : le cœur (`src/lib`, `src/domains`, `src/connectors`, `src/automations`, `src/ai`, `src/actions`, `scripts`) n'importe ni Next.js ni React. ESLint fait échouer la CI sinon.

Seconde règle ([ADR 0045](decisions/0045-couche-d-actions.md), lot 15) : pour un module passé aux actions, une écriture passe par `runAction` (ou `ownerAction` dans une route) ; ESLint refuse que l'interface ou la colle importe ses fonctions d'écriture. Détail dans [src/actions/README.md](../src/actions/README.md). Le worker et les scripts n'utilisent que ce cœur : c'est pourquoi l'image `worker` ne contient pas l'application web.

Conventions du cœur :

- chaque fonction reçoit sa connexion (`db: Queryable`) : un `Pool` pour une lecture, un `PoolClient` pour s'exécuter dans la transaction de l'appelant ;
- `withTransaction(db, work)` ouvre une transaction sur un pool, ou réutilise celle d'un client : les fonctions s'appellent les unes les autres sans transactions imbriquées ;
- les entrées sont validées par Zod au bord du cœur (`itemInputSchema`, `linkInputSchema`…) ;
- les erreurs prévues sont des `AppError` à code stable (`NOT_FOUND`, `CONFLICT`…), traduites en HTTP par `src/server/http.ts`.

## Modèle de données (lot 00)

| Table                                                                             | Migration | Rôle                                                                                           |
| --------------------------------------------------------------------------------- | --------- | ---------------------------------------------------------------------------------------------- |
| `platform_metadata`                                                               | 0001      | Repère du socle (`foundation = lot-00`), lu par la recette et le test de restauration          |
| `schema_migrations`                                                               | migrateur | Migrations appliquées et leur empreinte SHA-256                                                |
| `user`, `session`, `account`, `verification`, `twoFactor`, `passkey`, `rateLimit` | 0002      | Schéma exact de Better Auth ; index `user_single_owner` : un seul propriétaire (depuis 0036)   |
| `contexts`                                                                        | 0003      | Perso, Tigerstorm, Parasport Manager, Prêt, Volte, Homestead, Santé… (couleur, ordre, archive) |
| `items`                                                                           | 0003      | Éléments universels : tout ce que SYLAS connaît (tâche, mail, personne, transaction…)          |
| `item_links`                                                                      | 0003      | Liens orientés entre deux éléments, avec leur nature (`prepares`, `involves`…)                 |
| `events`, `event_cursors`                                                         | 0004      | Journal d'événements et position de lecture de chaque consommateur                             |
| `audit_log`                                                                       | 0004      | Qui a fait quoi, quand, d'où — en ajout seul                                                   |
| `notifications`, `push_subscriptions`                                             | 0005      | Notifications du cockpit et appareils abonnés aux notifications push                           |
| `connectors`, `connector_runs`                                                    | 0006      | Configuration, secrets chiffrés, état et historique des synchronisations                       |
| `module_settings`                                                                 | 0007      | Interrupteur de chaque module (le catalogue est dans `src/lib/modules/registry.ts`)            |
| `system_checks`, `worker_heartbeats`, `backup_runs`                               | 0007      | Santé du système, vie du worker, historique des sauvegardes                                    |

### Éléments et liens ([ADR 0004](decisions/0004-elements-et-liens.md))

Chaque module garde ses propres tables pour ses détails (une tâche a une échéance, une transaction un montant) **et** inscrit chaque objet dans `items`. Ce tronc commun donne gratuitement à tous les modules : la recherche ⌘K, les liens vers n'importe quel autre élément, le contexte, la frise de vie, le journal. Un élément venu d'une source externe est repéré par `(source, external_id)` : une synchronisation rejouée ne crée jamais de doublon.

Les liens sont orientés et nommés dans les deux sens (« Prépare » / « Préparé par »). La relation `related` est symétrique : la base la range toujours dans le même ordre, pour qu'A–B et B–A ne fassent qu'un.

### Recherche ⌘K

Deux moteurs dans PostgreSQL, combinés dans `src/lib/search/search.ts` :

1. plein texte français sans accents (configuration `sylas_fr` = `unaccent` + racines françaises) : « reunions » trouve « Réunion budget » ;
2. trigrammes sur le titre : fautes de frappe et débuts de mot (« tigerst » trouve « Tigerstorm »).

La base doit être en UTF-8 avec la locale `builtin` (`C.UTF-8`) : sinon les lettres accentuées coupent les mots. La migration 0001 refuse une base mal créée. La recherche « par le sens » (pgvector) viendra au lot 7.

## Modèle de données (lot 01)

| Table                                             | Migration | Rôle                                                                                                      |
| ------------------------------------------------- | --------- | --------------------------------------------------------------------------------------------------------- |
| `tasks`                                           | 0008      | Une tâche par élément : état, importance, échéance (+ heure), « à faire le », durée, rubrique, répétition |
| `projects`                                        | 0008      | Projets et sous-projets (un niveau)                                                                       |
| `task_categories`                                 | 0008      | Catégories du menu déroulant                                                                              |
| `task_templates`, `task_template_steps`           | 0008      | Modèles de préparation et de suivi (« Match Tigerstorm » : J-3, J-1, J+1)                                 |
| `task_template_applications`                      | 0008      | Mémoire des modèles appliqués (jamais deux fois par occurrence)                                           |
| `recurring_deadlines`, `recurring_deadline_tasks` | 0008      | Échéances récurrentes et la tâche créée pour chaque date                                                  |
| `capture_tokens`                                  | 0008      | Jetons des Raccourcis iOS (empreinte SHA-256 seulement)                                                   |
| `calendars`                                       | 0009      | Calendriers d'iCloud et de Parasport Manager : contexte, synchronisé, modifiable, par défaut, ctag        |
| `calendar_events`                                 | 0009      | Un objet iCalendar par événement, gardé tel quel, avec ETag et état de synchronisation                    |
| `calendar_occurrences`                            | 0009      | Occurrences calculées sur une fenêtre glissante (−90 / +400 jours)                                        |
| `calendar_outbox`                                 | 0009      | Changements à envoyer vers Apple Calendar (un seul en attente par événement)                              |

Une colonne `date` (échéance) arrive en texte `AAAA-MM-JJ` dans le code (`src/lib/db/index.ts`) : une date du calendrier n'a pas de fuseau. Les heures d'Alex sont celles de Bruxelles (`src/lib/time.ts`), quel que soit le fuseau du serveur, de la base ou de l'appareil : un écran formate par `src/components/format.ts`, un champ `datetime-local` se lit comme une heure de Bruxelles (`fromDateTimeInput`), et une requête reçoit « aujourd'hui » en paramètre (`localDate()`) au lieu de `current_date`, qui suit l'horloge de la base.

### Agenda dans les deux sens ([ADR 0014](decisions/0014-agenda-deux-sens.md))

```
 iPhone ── iCloud CalDAV ◄────────── PUT If-Match / DELETE If-Match ─────────┐
                │                                                              │
   worker : connecteur icloud (10 min)                         worker : envoi (30 s + réveil LISTEN)
   ctag changé ? → liste (adresse, ETag) → multiget             calendar_outbox → sync.ts:pushOutbox
                │                                                              ▲
                ▼                                                              │
   calendar_events / calendar_occurrences ◄── Alex : créer, modifier, supprimer, glisser une tâche
```

En cas de conflit (412), la version d'Apple Calendar gagne et Alex reçoit une notification ; un objet identique à notre version (réponse perdue) compte comme envoyé.

## Modèle de données (lot 02)

| Table                                           | Migration | Rôle                                                                                                                     |
| ----------------------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------ |
| `ai_settings`                                   | 0010      | Une ligne : clé Claude chiffrée (+ ses 4 derniers caractères), plafond du mois, lieu de la météo                         |
| `ai_calls`                                      | 0010      | Un appel à Claude : usage, modèle, jetons, coût, durée, état — jamais le contenu                                         |
| `assistant_conversations`, `assistant_messages` | 0010      | Conversations de l'assistant (web ou Siri), contamination par un contenu externe, messages tels qu'envoyés à l'API       |
| `ai_proposals`                                  | 0010      | Propositions de l'IA (tâche, événement, fermeture dans une app, créneau) : en attente, validées, refusées…               |
| `briefings`                                     | 0010      | Textes de SYLAS (briefing, revue, digest, point hebdo), un par type et par période                                       |
| `oauth_apps`, `oauth_states`                    | 0011      | Applications OAuth d'Alex (secret chiffré) ; allers-retours d'autorisation (empreinte du `state`, 10 minutes)            |
| `mail_messages`                                 | 0011      | Archive locale : un mail par élément `mail` (en-têtes, texte, HTML bornés, pièces jointes décrites)                      |
| `mail_triage`                                   | 0011      | Tri d'un mail : état, type, urgence, résumé, échéance, réponse attendue, ce qui a été repéré, méthode, version du prompt |
| `mail_drafts`, `mail_outbox`                    | 0011      | Brouillons de réponse ; boîte d'envoi (envoi, rangement, lu), un seul envoi en attente par mail                          |
| `parcels`                                       | 0011      | Colis (élément `parcel`) : magasin, commande, suivi, dates, fin du délai de retour                                       |
| `automation_rules`, `automation_runs`           | 0012      | Règles (SYLAS et Alex) : interrupteur, horaire, prochain passage ; journal (un passage par règle et événement)           |
| `hub_tasks`, `hub_requests`, `hub_metrics`      | 0013      | Copie de travail des tâches, demandes et indicateurs des applications du méga hub                                        |
| `hub_outbox`                                    | 0013      | Fermetures validées à envoyer aux applications (clé d'idempotence `requestId`)                                           |
| `github_activity`                               | 0013      | Activité GitHub des dépôts suivis (60 jours)                                                                             |

### Un mail, de la boîte d'Alex à la tâche ([ADR 0018](decisions/0018-mails.md))

```
 Gmail / Outlook ──► worker : connecteur (history / delta) ──► mail_messages + élément « mail » ──► mail.received
                                                                                                        │
   worker : tri (2 min + réveil) ── règles (envoi de masse) ou Claude Haiku SANS outil (JSON validé) ◄──┘
        │
        ▼ mail_triage + mail.triaged (sans contenu)
   moteur d'automatisations : Mail → tâche · Colis et retours · Demandes → tickets · Ranger les newsletters
        │
        ▼
   Alex : /mails/[id] → « Proposer une réponse » (Sonnet) → fenêtre de rédaction → « Envoyer » → mail_outbox → push du connecteur
```

### Claude ([ADR 0017](decisions/0017-ia-claude.md), [ADR 0019](decisions/0019-assistant.md))

```
 tri · brouillon · briefing · revue · digest · point hebdo · captures · assistant (chat, Siri)
        │ un USAGE par appel (modèle, effort, réflexion : src/ai/models.ts)
        ▼
 src/ai/gateway.ts : clé → plafond du mois (coût maximal) → masquage → appel → ai_calls + audit (sans contenu)
        │
        ▼
 src/ai/claude.ts : POST /v1/messages (fetch + Zod, essais automatiques sur 429/5xx/529)
```

Contenu externe toujours entre balises (`untrusted()`) ; l'IA qui lit un contenu externe n'a aucun outil d'action ; l'assistant n'a que des outils de lecture et de proposition, bloqués dès qu'il a lu un contenu externe.

### Méga hub ([ADR 0021](decisions/0021-contrat-sylas.md))

```
 Parasport Manager, Prêt, Volte… : <base>/api/sylas/v1/{info, tasks, requests, metrics, tasks/{id}/close}
        ▲ GET toutes les 5 min (Bearer sylas_app_…)              ▲ POST close (requestId) après « Valider »
        │                                                         │
 worker : connecteur sylas-contract ──► hub_tasks / hub_requests / hub_metrics      hub_outbox ◄── Alex
```

## Modèle de données (lot 03)

| Table                                                                                 | Migration    | Rôle                                                                                                               |
| ------------------------------------------------------------------------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------ |
| `crm_address_books`                                                                   | 0014         | Carnets iCloud : synchronisé, modifiable, carnet des nouvelles fiches                                              |
| `crm_people`, `crm_emails`                                                            | 0014         | Une personne par élément `person` : champs synchronisés, champs du CRM, vCard brute, ETag ; adresses en minuscules |
| `crm_organizations`                                                                   | 0014         | Une organisation par élément `organization` (nom de comparaison unique)                                            |
| `crm_relationships`, `crm_interactions`                                               | 0014         | Relations typées entre deux personnes ; échanges (mails, rendez-vous, notes d'Alex)                                |
| `crm_contact_outbox`                                                                  | 0014         | Changements à envoyer à iCloud, une opération en attente par personne                                              |
| `health_treatments`, `health_intakes`                                                 | 0015         | Traitements (nom et consignes chiffrés, posologie, stock, épisode de stock bas) ; prises notées                    |
| `health_conditions`, `health_vaccines`, `health_appointments`, `health_practitioners` | 0015         | Dossier de santé, chiffré champ par champ ; éléments `health_record` au titre générique                            |
| `shopping_list_items`                                                                 | 0015         | Liste de courses (ajout d'Alex, ou de la règle de stock pour un complément non discret)                            |
| `shopping_history`                                                                    | 202612242156 | « Souvent achetés » : une ligne par article coché, avec son nombre d'achats (la liste, elle, se vide)              |
| `documents`, `document_files`                                                         | 0016         | Fiche d'un document (coffre ou Paperless) ; contenu chiffré d'un document du coffre, à part                        |
| `document_imports`                                                                    | 0016         | Documents à ranger (pièces jointes, Raccourci) : fichier en attente chiffré, état, tâche Paperless                 |

### Contacts dans les deux sens ([ADR 0023](decisions/0023-contacts-deux-sens.md))

```
 iPhone ⇄ iCloud (CardDAV, ETag) ⇄ worker : connecteur icloud-carddav
        lecture (15 min) : PROPFIND → multiget des fiches changées → crm_people (vCard brute) + élément « person »
        envoi (30 s)     : crm_contact_outbox → PUT/DELETE avec If-Match → 412 = iCloud gagne + notification
 Alex : /contacts → seuls N, FN, ORG, TITLE, EMAIL, TEL, BDAY, NOTE sont réécrits ; le reste de la vCard reste intact
```

### Santé ([ADR 0024](decisions/0024-sante-chiffree.md))

```
 /sante (connexion < 30 min, audit) ── trousseau ──► noms, doses, motifs déchiffrés (contexte par ligne et colonne)
 cockpit, /sante/prises, notification ── sans trousseau ──► « 8 h : 2 à prendre », « C'est pris » (aucun nom)
 Claude ✗ : la recherche de l'assistant écarte la santé ; le briefing reçoit les heures de prise APRÈS Claude
```

### Documents ([ADR 0025](decisions/0025-documents-coffre-et-paperless.md))

```
 Fiche d'un mail « Ranger » ─► document_imports (pending) ─► push du compte mail : téléchargement, type vérifié, chiffré (ready)
 Raccourci « Range ce ticket » (jeton « documents ») ─► document_imports (ready)
        ├─ identité, santé, ou pas de Paperless ─► coffre : documents + document_files (chiffré) ─► done
        └─ facture, contrat, garantie… ─► push du connecteur paperless : post_document ─► tâche suivie ─► fiche ─► done
 Paperless ─► connecteur paperless (15 min) : fiches modifiées ; contrôle complet toutes les 6 h (suppressions)
```

## Modèle de données (lot 04)

| Table                     | Migration | Rôle                                                                                                                                            |
| ------------------------- | --------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `finance_budgets`         | 0017      | Un budget d'Actual suivi (= un connecteur `actual-budget`) : synchro bancaire demandée et son échec, version du serveur                         |
| `finance_accounts`        | 0017      | Comptes : solde, hors budget, synchro bancaire (source, état), date et durée du consentement noté par Alex                                      |
| `finance_categories`      | 0017      | Catégories et groupes, dans l'ordre d'Actual                                                                                                    |
| `finance_transactions`    | 0017      | Une ligne catégorisable par élément `transaction` : montant (centimes), bénéficiaire, catégorie et qui l'a posée, proposition de Claude, avance |
| `finance_category_outbox` | 0017      | Catégories à écrire dans Actual, avec la catégorie attendue (conflit : Actual gagne)                                                            |
| `finance_budget_months`   | 0017      | Budget du mois en cours et du précédent, par catégorie                                                                                          |
| `finance_settings`        | 0017      | Classement par Claude (interrupteurs, seuil, plafond) et intervalle de la synchro bancaire                                                      |

### Finances ([ADR 0026](decisions/0026-finances-actual-budget.md), [ADR 0027](decisions/0027-classement-par-claude.md))

```
 banque ─► Enable Banking ─► actual (règles d'Actual) ◄── push (8 h) : synchro bancaire demandée
                               │
 worker : connecteur actual-budget (15 min) ─► @actual-app/api (tmpfs) ─► finance_* + éléments « transaction »
        tâche finance-classify (5 min) ─► Claude Haiku ─► sûr et ≤ 500 € : appliqué │ sinon : proposé
 Alex : /finances (à classer, patrimoine) ─► catégorie ─► finance_category_outbox ─► push : relit Actual, écrit (Actual gagne)
 web : Réglages › Finances ─► API HTTP du serveur d'Actual (mot de passe essayé, budgets) ; jamais la bibliothèque
```

## Modèle de données (lot 05)

| Table                                  | Migration | Rôle                                                                                                                                     |
| -------------------------------------- | --------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `workouts`                             | 0018      | Une séance par élément `workout` : sport, source (Apple Santé, arrivée à la salle, saisie), état (faite, à confirmer), mesures, rotation |
| `sport_settings`, `sport_routines`     | 0018      | Jours d'entraînement et forme du jour ; séances de la rotation (contenu, version allégée, ordre)                                         |
| `sport_goals`, `sport_medals`          | 0018      | Objectifs (volume sur une période, course datée) rattachés à un élément `goal` ; médailles gagnées (code du palier)                      |
| `sport_skills`, `sport_skill_steps`    | 0018      | Compétences de calisthenics par étapes ; date de chaque étape franchie                                                                   |
| `sport_equipment`, `sport_maintenance` | 0018      | Vélos et chaussures (compteur de départ, par défaut) ; entretiens par intervalle de kilomètres, tâche de rappel reliée                   |
| `sport_readiness`                      | 0018      | Forme du jour : un niveau et des raisons génériques, jamais une mesure ; notification déjà faite                                         |
| `health_metrics`                       | 0018      | Mesures d'Apple Santé par sorte et par jour, valeur chiffrée (module Santé)                                                              |
| `apple_health_receipts`                | 0018      | Envois de Health Auto Export : nombres seulement, 60 jours                                                                               |
| `strava_activities`, `strava_gear`     | 0018      | Cache d'affichage de Strava, 7 jours au plus ; effacé avec le connecteur                                                                 |
| `habits`, `habit_checks`               | 0019      | Habitudes (fréquence, règle pour se cocher seule, source Notion) ; coches par jour et qui les a posées                                   |
| `journal_entries`                      | 0019      | Une entrée par jour (élément `journal_entry`) : humeur en clair, texte et journée photographiée chiffrés                                 |

### Sport ([ADR 0028](decisions/0028-sport-apple-sante-et-strava.md))

```
 Apple Watch ─► Apple Santé ─► Health Auto Export (iPhone déverrouillé) ─► POST /api/capture/sante (jeton « Apple Santé »)
        séances ─► workouts + éléments « workout » (identifiant de l'app : pas de doublon) ─► sport.workout_recorded
        mesures ─► health_metrics (chiffrées) ─► health.metrics_received ─► forme du jour (worker) ─► sport_readiness
 Raccourci « Arrivée » ─► POST /api/capture/sport (jeton « Sport ») ─► séance à confirmer (rotation suivante)
        ◄── confirmée par la séance de la montre (−4 h / +30 min), ou d'un clic
 Strava ─► connecteur strava (30 min) ─► strava_activities / strava_gear (7 jours, purge horaire) ─► affichage seulement
```

### Journal ([ADR 0029](decisions/0029-journal-et-habitudes.md))

```
 agenda + séances + arrivées + tâches faites + habitudes ─► gatherDay ─► journée affichée
        21 h 30 (ou première écriture) ─► photographiée, chiffrée (journal_entries.facts_encrypted)
 Alex : humeur (en clair) + texte (chiffré) ; rappel du soir sans contenu si rien n'est écrit
 séance ou mesures reçues, et 22 h ─► habitudes cochées seules (une coche d'Alex gagne toujours)
```

## Modèle de données (lot 06)

| Table                          | Migration | Rôle                                                                                                                              |
| ------------------------------ | --------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `places`                       | 0020      | Un lieu par élément `place` : pays (ISO), coordonnées, premier et dernier jour de visite, source (à la main, Immich, réservation) |
| `trips`, `trip_stops`          | 0020      | Un voyage par élément `trip` (dates ou idée, budget, carnet, couverture) ; ses étapes, dans l'ordre                               |
| `trip_photos`                  | 0020      | Métadonnées des photos d'Immich (jour local, GPS, ville, pays) ; les images restent dans Immich                                   |
| `tickets`                      | 0021      | Un billet par élément `ticket` (15 sortes) : jour, lieu, prix, voyage, événement de l'agenda, mail d'origine (un billet par mail) |
| `booking_extractions`          | 0021      | Lecture des mails « billet » par Claude, validée, et la proposition faite à Alex                                                  |
| `trophies`                     | 0021      | Un trophée par élément `trophy` ; code unique pour un trophée automatique                                                         |
| `life_goals`                   | 0021      | Objectifs de l'année (élément `goal`) : mesure calculée ou tenue à la main, cible, état                                           |
| `year_recaps`, `monthly_ideas` | 0021      | Chiffres de l'année et texte du cadre ; idée du mois (une ligne de la bucket list)                                                |

### Voyages ([ADR 0030](decisions/0030-voyages-immich-et-carte.md))

```
 iPhone ─► app Immich ─► immich-server (NAS) ◄── connecteur immich (1 h, 5 voyages par passage, clé asset.read + asset.view)
        métadonnées des photos des jours du voyage ─► trip_photos ─► lieux par ville (places), étapes si aucune
 navigateur ─► /api/voyages/photos/<id> (photo d'un voyage connu) ─► web ─► Immich (clé ajoutée côté serveur)
 navigateur ─► /api/carte/... (Range) ─► data/carte (monde.pmtiles, polices, icônes) : carte sans Internet
 fin du voyage (10 h) ─► faits (étapes, photos par ville, dépenses, billets) ─► Claude Sonnet ─► brouillon du carnet
```

### Hall of Fame ([ADR 0031](decisions/0031-hall-of-fame.md))

```
 mail trié « billet » ─► booking_extractions ─► Claude Haiku (sans outil) ─► lecture validée ─► proposition file_booking
        Alex valide ─► billet + événement de l'agenda + voyage créé ou rejoint + PDF vers Documents (une transaction)
 sport.record_set / medal_earned / skill_progressed / goal_achieved, travel.country_discovered, hof.bucket_checked,
 hof.goal_achieved ─► « Trophées automatiques » ─► trophée (code unique) ; 7 h 15 : visites, objectifs, rattrapage
 1er du mois ─► idée du mois (Claude Haiku parmi b1…bN, ou SYLAS) ; 31 décembre ─► récap + texte du cadre (Sonnet)
```

## Modèle de données (lot 07)

| Table                                    | Migration | Rôle                                                                                                                        |
| ---------------------------------------- | --------- | --------------------------------------------------------------------------------------------------------------------------- |
| `notes`                                  | 0022      | Une note par élément `note` : document à blocs revalidé (JSON), texte brut et plein texte français, catégorie, modèle, mémo |
| `note_chunks`                            | 0022      | Morceaux d'une note et leur vecteur (`real[]`, modèle) pour la recherche par le sens ; fonction `sylas_dot`                 |
| `quotes`                                 | 0022      | Une citation par élément `quote` : texte, auteur, thème, langue                                                             |
| `homestead_spaces`, `homestead_elements` | 0023      | Espaces (zones, état, priorité, phase, budget) et éléments à prévoir (coût, état), éléments `homestead_item`                |
| `homestead_element_spaces`               | 0023      | Les espaces d'un élément                                                                                                    |
| `plants`, `garden_reminders`             | 0023      | Plantes (élément `plant`, mois de semis, plantation, récolte…) ; rappels du potager déjà créés (mois × geste)               |
| `land_criteria`, `land_listings`         | 0023      | Critères d'Alex (une ligne) ; annonces de terrain (élément `land_listing`, adresse unique, notes d'Alex)                    |
| `land_extractions`                       | 0023      | File des alertes mail à lire par Claude                                                                                     |

### Notes ([ADR 0032](decisions/0032-notes-blocs-et-recherche-locale.md))

```
 navigateur (TipTap) ─► PATCH /api/notes/<id> (JSON) ─► parseNoteDoc (liste fermée) ─► notes + liens « mentions »
 worker (2 min) ─► notes changées (empreinte SHA-256) ─► morceaux ─► embeddings (TEI, NAS) ─► note_chunks
 « Par le sens » ─► /api/notes/sens ─► vecteur de la question ─► sylas_dot sur note_chunks ─► notes proches
 iPhone : dictée ─► Raccourci ─► /api/capture/note (jeton « notes ») ─► note rattachée à la réunion
        note.memo_received ─► Claude Sonnet (sans outil) ─► compte rendu + décisions ; tâches = propositions
```

### Homestead ([ADR 0033](decisions/0033-homestead.md))

```
 espaces × zones (eau, énergie, nourriture, déchets…) × phases ─► budget ; transactions d'Actual reliées (part_of) ─► dépensé
 8 h 20 ─► plantes du mois ─► une tâche par geste (semer, planter, récolter), une fois par mois (garden_reminders)
 mail trié d'un site suivi ─► land_extractions ─► Claude Haiku (sans outil) ─► annonces (adresse unique) ─► note sur 100
```

## Modèle de données (lot 08)

| Table               | Migration | Rôle                                                                                                                              |
| ------------------- | --------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `books`             | 0024      | Un livre par élément `book` : ISBN-13 unique, auteurs, état et dates de lecture, note, format, couverture (500 Ko au plus)        |
| `inventory_objects` | 0024      | Un objet par élément `object` : catégorie, pièce, collection, marque, modèle, série, prix, valeur, garantie, photo (5 Mo au plus) |
| `wishes`            | 0024      | Une envie par élément `wish` : prix, adresse web, priorité, catégorie, obtention et objet créé                                    |
| `loans`             | 0024      | Prêts d'un livre ou d'un objet (prêté ou emprunté), fiche du CRM ou nom, dates, tâche de rappel ; un seul prêt ouvert par élément |

Les objectifs du Hall of Fame gagnent la mesure `books` (livres lus).

### Inventaire ([ADR 0034](decisions/0034-inventaire.md))

```
 iPhone ou Mac : caméra ─► ZXing (dans la page) ─► EAN-13 978/979 ─► POST /api/inventaire/livres/isbn (ISBN seul)
        serveur ─► Open Library (fiche, puis couverture vérifiée) ─► books (+ couverture en base) ; panne ─► fiche à la main
 objet ─► facture (coffre ou Paperless, attached_to) ; achat (transaction d'Actual, paid_by) ; photo en base
 prêt avec date ─► tâche « Récupérer … » (involves objet et personne) ; « C'est rendu » ─► tâche faite
 8 h 25 ─► garanties qui finissent dans 30 jours ─► une tâche par date de fin ; 18 h 05 ─► prêts en retard ─► notification sans nom
 /inventaire/assurance ─► page imprimable par pièce ─► impression du navigateur (PDF)
```

## Modèle de données (lot 09)

| Table                                 | Migration    | Rôle                                                                                                                     |
| ------------------------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------ |
| `home_entities`                       | 0025         | Copie des appareils de Home Assistant (domaine, nom, pièce, état, attributs bornés, épinglé), relue toutes les 5 minutes |
| `home_settings`                       | 0025         | Une ligne : scènes de la soirée et du mode absence, boîtes et texte de la réponse automatique                            |
| `home_away_plans`                     | 0025         | Mode absence validé d'un voyage : dates, scènes, boîtes, étapes faites                                                   |
| `media_profiles`, `media_watch`       | 0025         | Profils de Streameo ; une ligne par profil × vidéo (fiche, position, en cours ou finie)                                  |
| `media_watchlist`                     | 202612242155 | Streameo : la liste « À voir », tenue à la main (titre, genre, mot libre, soir prévu)                                    |
| `media_finishes`                      | 0025         | Chaque visionnage fini (historique, récap de l'année)                                                                    |
| `media_events_seen`, `media_settings` | 0025         | Identifiants des événements reçus (doublons, 30 jours) ; adresse de Streameo                                             |

Nouvelle portée de jeton `streameo` ; nouvelle mesure d'objectif `films`.

### Maison ([ADR 0035](decisions/0035-maison-et-streameo.md))

```
 worker (5 min) ─► Home Assistant GET /api/states + POST /api/template (pièces) ─► home_entities (copie, jamais person/device_tracker/camera)
 page Maison ─► POST /api/maison/action ─► runHomeService : appareil connu ? domaine pilotable ? service permis ? paramètres bornés ?
                                         (serrure, alarme, porte motorisée : toujours non) ─► POST /api/services/<domaine>/<service>
 voyage dans 3 jours ─► proposition set_away_mode ─► Alex valide ─► home_away_plans
        règle « Mode absence » ─► réponse automatique programmée (Gmail, Outlook) ; scène d'absence le 1er jour ; scène du retour le dernier
```

### Streameo (contrat Streameo v1)

```
 Streameo ─► POST /api/capture/streameo (jeton « streameo », 100 événements, idempotent) ─► media_watch, media_finishes
        media.playback_started (en direct, le soir) ─► règle « Soirée Streameo » ─► scène choisie dans Home Assistant
        media.playback_finished (film) ─► historique, récap de l'année, objectif « films », trophée « Cinéphile » (10, 25, 50…)
```

## Modèle de données (lot 10)

| Table                    | Migration | Rôle                                                                                                                                     |
| ------------------------ | --------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `homestead_plan`         | 0026      | Une ligne : dimensions et contours du terrain, position, nord, annonce reliée, relief (cm tous les 2 m), besoin de chaleur               |
| `homestead_parts`        | 0026      | Une partie posée (23 sortes) : dimensions en mètres, rotation, toit, matière, arcades, zone de Home Assistant, espace du lot 7, archivée |
| `homestead_levels`       | 0026      | Les niveaux d'un bâtiment (−3 à 6) : nom, hauteur ; une pièce est une partie avec un parent et un niveau                                 |
| `homestead_lines`        | 0026      | Les lignes des réseaux (rigoles, tuyaux, câbles, conduits) : sorte, points, parties reliées                                              |
| `homestead_flows`        | 0026      | Ce qu'une partie consomme, produit ou stocke par jour, sur un réseau, avec le capteur de Home Assistant qui le mesure                    |
| `homestead_maintenance`  | 0026      | Règles d'entretien d'une partie : au calendrier ou sur capteur ; tâche, notification ou geste ; dernière fois, en alerte                 |
| `homestead_heat_options` | 0026      | Chauffages à comparer : installation, rendement, part gratuite, prix de l'énergie, choisi                                                |
| `homestead_windows`      | 0026      | Place et fermeture des fenêtres flottantes d'une partie                                                                                  |

### Plan 3D du Homestead ([ADR 0037](decisions/0037-plan-3d-du-homestead.md))

```
 /homestead/plan ─► loadPlanView (une lecture) ─► studio.tsx ─► import dynamique de scene.ts (Three.js) ─► WebGL
        clic sur une partie ─► fenêtres (Aperçu, Énergie, Eau, Entretien, Actions, À faire, Budget, Plantes) ─► place retenue
        vue réseau ─► networkTotals + breakdownByPart (dans le navigateur) ─► bilan à gauche, détail pièce par pièce
 partie « à planifier » ─► espace du lot 7 (état, phase, budget, dépenses d'Actual, étapes) : rien n'est recopié
 7 h 40 et home.synced ─► « Entretien du Homestead » ─► règle due au calendrier ou capteur qui PASSE hors limites
        ─► tâche, notification (sans la mesure) ou geste vérifié par runHomeService (jamais serrure, alarme, porte)
```

## Modèle de données (lot 11)

| Table             | Migration | Rôle                                                                                                                                                                                                                    |
| ----------------- | --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `homestead_finds` | 0027      | Une trouvaille (élément `homestead_find`) : sorte, état, thème, rayon, espace et besoin, lien (unique), site, prix, pour et contre, canal ; aperçu du lien (titre, description, image ≤ 500 Ko) ; proposition de Claude |
| `land_listings`   | 0027      | Complétée : pays, type de lieu (isolé, hameau, village, ville), distance, risques auxquels le lieu résiste ; source « notion »                                                                                          |

Les contraintes de `capture_tokens` (portée « homestead ») et de `homestead_windows` (fenêtre « finds ») acceptent les nouvelles valeurs.

### Trouvailles du Homestead ([ADR 0038](decisions/0038-trouvailles-du-homestead.md))

```
 champ unique (Trouvailles, vue d'ensemble, palette) ─► POST /api/homestead/trouvailles ─┐
 iPhone « Pour le Homestead » / « Dis Siri, Homestead » ─► POST /api/capture/homestead ──┤ (jeton « homestead », dépôt seul)
                                                                                         ▼
        captureFind : lien nettoyé, déjà connu ? → notes complétées ; sinon « À trier » ─► homestead.find_captured
 worker « Trouvailles du Homestead » (événement, ou toutes les 10 min)
        1. aperçu : le NAS lit la page (adresses publiques seulement) ─► titre, description, image vérifiée
        2. proposition : Claude Haiku SANS outil (<trouvaille> + espaces et besoins numérotés) ─► sorte, thème, titre, espace…
 /homestead/trouvailles « À trier » ─► Alex corrige ou valide ─► POST /[id]/valider ─► rangée
 import Notion (--catalogue, --equipements, --lieux) ─► trouvailles déjà rangées, notes, annonces ─► aperçus seulement
```

## Modèle de données (lot 12)

| Table               | Migration | Rôle                                                                                                                                        |
| ------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `homestead_parts`   | 0028      | Gagne `site` (`homestead` ou `home`) et la sorte `furniture` (un meuble, enfant d'une pièce) ; « Chez moi » ne se planifie pas (contrainte) |
| `home_plan`         | 0028      | L'emprise de « Chez moi » (une ligne : largeur et profondeur)                                                                               |
| `furniture_shelves` | 0028      | Les cases d'un meuble : colonne, étagère, largeur, hauteur et profondeur utiles (cm), genre accueilli                                       |
| `placements`        | 0028      | La place d'un élément dans une maison : étagère et rang ; une par élément et par maison                                                     |
| `books`             | 0028      | Gagne genre (validé, proposé, source, essais), sujets d'Open Library, reliure, hauteur et épaisseur saisies, couleur du dos                 |

### Bibliothèque en 3D ([ADR 0039](decisions/0039-bibliotheque-3d.md))

```
 Maison › Plan 3D (« Chez moi »)  ─┐                       Homestead › Plan 3D ─┐
   logement, pièces, meubles       ├─ homestead_parts (site) ─ furniture_shelves ┤
 Inventaire › Bibliothèque ────────┴─ placements (livre, maison, étagère, rang) ─┘
   meuble de près : vue 3D (shelf-scene.ts) + liste ─ POST/DELETE /api/inventaire/rangement
   « je range une étagère » ─ POST /rangement/scan (ISBN → livre existant ou Open Library → au bout)
   pré-tri ─ POST /rangement/proposition (aperçu, rien d'écrit) → POST /rangement/appliquer
 worker « Genre des livres » : Open Library (ISBN seul) → sinon Claude Haiku SANS outil (titre, auteurs)
   → proposition → Alex valide (POST /api/inventaire/livres/genres)
 navigateur : couverture → un pixel → POST /api/inventaire/livres/couleurs (une fois par livre)
```

## Modèle de données (lot 12B)

| Table               | Migration | Rôle                                                                                                                                    |
| ------------------- | --------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `object_categories` | 0029      | Catégories des objets, deux niveaux (déclencheur) ; les catégories du lot 8 gardent leur code ; nom unique sous un même parent          |
| `inventory_objects` | 0029      | Gagne `category_id` (la catégorie choisie), largeur, hauteur, profondeur (cm) et `fragile` ; `category` garde le code du premier niveau |
| `homestead_parts`   | 0029      | Gagne `furniture_style` (bibliothèque, commode, table, siège, lit, autre) et `object_id` (le meuble est cet objet, une fois par maison) |

### Objets dans les meubles et déménagement ([ADR 0040](decisions/0040-objets-meubles-demenagement.md))

```
 Inventaire › Objets ─ catégories (POST/PATCH/DELETE /api/inventaire/categories) ─ object_categories
   fiche d'un objet › Emplacements ─ POST /api/inventaire/rangement (même table placements que les livres)
 Plan 3D › meuble ─ forme (furniture_style) ─ dessus (une case) ou étagères ─ « c'est un objet » (object_id)
 pré-tri ─ les objets posés restent (fixed) ; les livres seulement dans les bibliothèques
 Inventaire › Déménagement ─ movingPlanView : placements chez moi + au Homestead
   → movingPlan (pur) : un carton par trajet, ~70 cm de dos, fragiles seuls, > 50 cm tel quel → étiquettes
```

## Messages (intégration du 19/12/2026)

| Table                   | Migration    | Rôle                                                                                                  |
| ----------------------- | ------------ | ----------------------------------------------------------------------------------------------------- |
| `slack_waiting`         | 0059         | Gagne contact, casquette, échéance de réponse, identité montrée, révision (liens d'un échange)        |
| `shared_messages`       | 0060         | Messages du Mac ou partagés : expéditeur et texte chiffrés, réseau, date, liens, `from_bridge` (0061) |
| `message_receipts`      | 0061         | Empreintes opaques déjà reçues du Mac : un message n'entre qu'une fois                                |
| `capture_tokens`        | 0061         | Portée `messages` : dépôt seulement                                                                   |
| `message_relay_reports` | 202612191544 | Dernier bilan de la relève par jeton (états d'une liste fermée)                                       |

```
 Mac : launchd (local.sylas.releve, toutes les 2 min) → agent.py 2.0 → releve.py (copie installée, empreinte vérifiée)
   Beeper Desktop (GET 127.0.0.1:23373, jeton du Trousseau) → textes privés entrants des comptes choisis
   → POST /api/capture/messages (HTTPS par Tailscale, jeton « Messages » du Trousseau)
       { check } → vérifie le jeton (met à jour last_used_at : l'indicateur voit le passage)
       { items } → messages.receive → message_receipts + shared_messages (chiffré) + une alerte non lue
       { status } → messages.relay.report → message_relay_reports (+ événement si un état change)
 Slack : connecteur (10 min) → slack_waiting → une alerte par relevé
 /messages : Slack en attente + shared_messages, liens contact / casquette / échéance ; Réglages › Messages : indicateur
```

Le module `messages` a son interrupteur : coupé, la page le dit et `messages.receive` refuse (l'agent réessaie au passage suivant, rien n'est perdu tant que Beeper garde le texte).

## Journal d'événements ([ADR 0005](decisions/0005-journal-d-evenements.md))

```
 createItem / linkItems / setModuleEnabled / recordChecks / notify…
        │ dans la MÊME transaction que la modification
        ▼
 INSERT INTO events (type, actor, item_id, payload, tx_id)
        │ au COMMIT : NOTIFY sylas_events
        ▼
 worker : LISTEN → drainEvents("notifications.push", …) → push vers l'iPhone
          drainEvents("automations", …) → règles du centre d'automatisations (lot 2)
```

- Un événement est écrit dans la transaction de ce qu'il décrit : pas d'élément sans événement, pas d'événement fantôme.
- Les consommateurs lisent dans l'ordre `(tx_id, id)` et seulement derrière la plus vieille transaction encore ouverte : un événement écrit par une transaction lente n'est **jamais** sauté (`src/lib/events/consume.ts`, test « ne saute jamais un événement »).
- Garantie « au moins une fois » : le traitement et l'avancée du curseur sont dans la même transaction ; un consommateur doit être idempotent.
- Les événements ne se modifient pas (trigger). Les charges utiles ne contiennent jamais de contenu (titre, texte) : le journal est conservé pour toujours.

Contrepartie connue : une transaction longue (synchronisation de connecteur, limitée à 5 minutes) retarde la lecture du journal d'autant.

## Parcours d'une requête

```
GET /reglages/securite
  src/proxy.ts            nonce neuf → Content-Security-Policy
  (owner)/layout.tsx      session ? sinon /connexion
  page.tsx                requireOwnerPage({ allowIncompleteSecurity: true })
  src/lib/auth/owner.ts   état de la sécurité (passkey + TOTP)

POST /api/contexts
  route.ts                requireOwnerApi → assertSameOrigin → readJson(schéma Zod)
  src/lib/contexts        createContext : transaction + audit
  src/server/http.ts      json() ou failure() (code stable, sans détail interne)
```

Routes API du lot 00 :

| Route                                 | Méthodes     | Rôle                                                |
| ------------------------------------- | ------------ | --------------------------------------------------- |
| `/api/auth/*`                         | GET, POST    | Better Auth (passkey, mot de passe, TOTP, sessions) |
| `/api/installation`                   | POST         | Création unique du compte (jeton d'installation)    |
| `/api/health`                         | GET          | Santé publique minimale (base, worker), sans donnée |
| `/api/search`                         | GET          | Recherche ⌘K                                        |
| `/api/items/[id]/links`               | GET, POST    | Liens d'un élément                                  |
| `/api/links/[id]`                     | DELETE       | Retirer un lien                                     |
| `/api/contexts`, `/api/contexts/[id]` | POST, PATCH  | Créer, renommer, recolorer, archiver un contexte    |
| `/api/modules/[id]`                   | PATCH        | Interrupteur d'un module                            |
| `/api/connectors/[id]`, `/sync`       | PATCH, POST  | Activer un connecteur, « Synchroniser maintenant »  |
| `/api/notifications`                  | GET, PATCH   | Lister, marquer comme lues                          |
| `/api/push`, `/api/push/test`         | POST, DELETE | Abonner / désabonner cet appareil, envoyer un test  |
| `/api/push/[id]`                      | DELETE       | Retirer un autre appareil (téléphone perdu)         |

Routes API du lot 01 :

| Route                                                       | Méthodes                 | Rôle                                                                               |
| ----------------------------------------------------------- | ------------------------ | ---------------------------------------------------------------------------------- |
| `/api/tasks`, `/api/tasks/quick`                            | POST                     | Créer une tâche (formulaire, ou phrase en français)                                |
| `/api/tasks/[id]`                                           | PATCH, DELETE            | Modifier (dont cocher), archiver                                                   |
| `/api/tasks/[id]/plan`                                      | POST                     | Placer la tâche dans un créneau (événement + lien + jour prévu)                    |
| `/api/tasks/[id]/reporter`                                  | POST                     | Reporter la tâche ; une tâche répétée garde le rythme de sa série (plan unique 22) |
| `/api/projects`, `/api/projects/[id]`                       | POST, PATCH, DELETE      | Projets                                                                            |
| `/api/task-categories`, `/[id]`                             | POST, PATCH              | Catégories                                                                         |
| `/api/task-templates`, `/[id]`                              | POST, PUT, PATCH, DELETE | Modèles de préparation et de suivi                                                 |
| `/api/recurring-deadlines`, `/[id]`                         | POST, PUT, DELETE        | Échéances récurrentes                                                              |
| `/api/capture-tokens`, `/[id]`                              | POST, DELETE             | Jetons des Raccourcis iOS (création : connexion récente)                           |
| `/api/capture`                                              | POST                     | Entrée des Raccourcis iOS (jeton, sans session ni Origin)                          |
| `/api/calendar/events`, `/[id]`                             | POST, PATCH, DELETE      | Événements (partent vers Apple Calendar)                                           |
| `/api/calendars/[id]`                                       | PATCH                    | Contexte, synchronisation, calendrier par défaut                                   |
| `/api/calendar/connect/icloud`, `/api/calendar/connect/pcm` | POST                     | Brancher iCloud ou le flux Parasport Manager (connexion récente)                   |
| `/api/calendar/outbox/[id]/retry`                           | POST                     | Relancer un envoi « en échec »                                                     |

Routes API du lot 02 :

| Route                                                     | Méthodes                 | Rôle                                                                        |
| --------------------------------------------------------- | ------------------------ | --------------------------------------------------------------------------- |
| `/api/ai/key`, `/api/ai/settings`                         | PUT, PATCH               | Clé Claude (connexion récente), plafond, lieu de la météo                   |
| `/api/mail/oauth-apps`                                    | PUT                      | Application OAuth Google ou Microsoft (connexion récente)                   |
| `/api/mail/accounts`, `/[id]`                             | POST, PATCH, DELETE      | Brancher (adresse d'autorisation), régler, débrancher une boîte             |
| `/api/mail/oauth/retour`                                  | GET                      | Retour de Google ou Microsoft (code + state), puis redirection              |
| `/api/mails/[id]`                                         | PATCH                    | Marquer traité ou à traiter                                                 |
| `/api/mails/[id]/triage`, `/triage/relance`               | POST                     | Corriger le tri ; renvoyer un mail dans la file du tri                      |
| `/api/mails/[id]/draft`, `/send`, `/archive`              | POST, PUT, DELETE        | Brouillon (proposé, enregistré, supprimé), envoi validé, rangement          |
| `/api/mails/[id]/html`                                    | GET                      | Corps HTML nettoyé pour l'iframe isolée (CSP `sandbox`)                     |
| `/api/parcels/[id]`                                       | PATCH                    | État d'un colis                                                             |
| `/api/assistant/conversations`, `/[id]`, `/[id]/messages` | POST, DELETE             | Conversations et questions (20 par minute)                                  |
| `/api/assistant/proposals/[id]`                           | POST                     | Valider ou refuser une proposition                                          |
| `/api/assistant/siri`                                     | POST                     | « Dis Siri, SYLAS » (jeton de portée « assistant », sans session ni Origin) |
| `/api/automations`, `/[id]`, `/[id]/run`, `/[id]/test`    | POST, PATCH, PUT, DELETE | Règles : créer, interrupteur, horaire, modifier, supprimer, lancer, tester  |
| `/api/hub/apps`, `/api/hub/github`                        | POST                     | Brancher une application (contrat SYLAS) ou GitHub                          |
| `/api/hub/tasks/[id]/close`, `/api/hub/requests/[id]`     | POST, PATCH              | Fermer une tâche dans son app ; suivi d'une demande reçue par mail          |

Routes API du lot 03 :

| Route                                                                                 | Méthodes                 | Rôle                                                                                                    |
| ------------------------------------------------------------------------------------- | ------------------------ | ------------------------------------------------------------------------------------------------------- |
| `/api/people`, `/[id]`, `/[id]/interactions`, `/[id]/relationships`, `/[id]/message`  | POST, PATCH, DELETE      | Personnes (partent vers iCloud), échanges notés, relations, message proposé (10 par minute)             |
| `/api/interactions/[id]`, `/api/relationships/[id]`                                   | DELETE                   | Retirer une note d'échange, une relation                                                                |
| `/api/organizations`, `/[id]`                                                         | POST, PATCH              | Organisations                                                                                           |
| `/api/contacts/connect`, `/api/address-books/[id]`, `/api/contacts/outbox/[id]/retry` | POST, PATCH              | Brancher les contacts (connexion récente), régler un carnet, relancer un envoi                          |
| `/api/medical/treatments`, `/[id]`, `/[id]/restock`                                   | POST, PATCH, DELETE      | Traitements (connexion récente)                                                                         |
| `/api/medical/intakes`, `/api/medical/slots`, `/api/medical/slots/saute`              | POST                     | Prise notée ; « C'est pris » ou « Pas ce soir » pour un créneau (session seulement, aucun nom)          |
| `/api/mails/[id]/payee`                                                               | POST                     | Facture notée payée dans SYLAS (statut local : aucun virement, aucune transaction), plan unique 21      |
| `/api/mails/[id]/tache`                                                               | POST                     | Tâche liée au mail, créée une seule fois (plan unique 22)                                               |
| `/api/medical/conditions`, `/vaccines`, `/appointments`, `/practitioners` (+ `/[id]`) | POST, PUT, PATCH, DELETE | Dossier de santé (connexion récente)                                                                    |
| `/api/shopping`, `/[id]`, `/clear`                                                    | POST, PATCH, DELETE      | Liste de courses                                                                                        |
| `/api/documents/coffre`                                                               | POST                     | Ranger un fichier dans le coffre (formulaire, connexion récente)                                        |
| `/api/documents/[id]`, `/[id]/fichier`                                                | PATCH, DELETE, GET       | Fiche d'un document ; effacer du coffre ; ouvrir ou télécharger le fichier (coffre : connexion récente) |
| `/api/documents/imports`, `/[id]/retry`                                               | POST                     | « Ranger » une pièce jointe ; « Réessayer »                                                             |
| `/api/documents/paperless`                                                            | POST                     | Brancher Paperless (jeton essayé, connexion récente)                                                    |
| `/api/capture/document`                                                               | POST                     | Raccourci « Range ce ticket » (jeton de portée « documents », sans session ni Origin)                   |

Routes API du lot 04 :

| Route                                                                | Méthodes  | Rôle                                                                                                 |
| -------------------------------------------------------------------- | --------- | ---------------------------------------------------------------------------------------------------- |
| `/api/finances/actual/essai`, `/api/finances/actual`                 | POST      | Essayer le mot de passe d'Actual et lister ses budgets ; suivre des budgets (connexion récente)      |
| `/api/finances/actual/mot-de-passe`                                  | PUT       | Nouveau mot de passe d'Actual, essayé puis recopié (connexion récente)                               |
| `/api/finances/budgets/[id]`                                         | PATCH     | Entité (contexte) d'un budget ; ses transactions suivent                                             |
| `/api/finances/comptes`                                              | PATCH     | Date et durée du consentement bancaire d'un compte                                                   |
| `/api/finances/reglages`                                             | PATCH     | Classement par Claude, seuil, plafond, synchro bancaire                                              |
| `/api/finances/transactions/[id]/categorie`                          | PUT       | Catégorie choisie par Alex                                                                           |
| `/api/finances/transactions/[id]/proposition`, `/annuler`, `/avance` | POST, PUT | Accepter ou écarter la proposition de Claude ; annuler son classement ; avance pour une entité       |
| `/api/finances/propositions`, `/api/finances/ecritures`              | POST      | « Tout valider » le lot montré ; relancer les seules écritures vers Actual en échec (plan unique 22) |

## Worker

`scripts/worker.ts` assemble des tâches planifiées (`src/lib/jobs/scheduler.ts` : jamais deux exécutions simultanées d'une même tâche, une erreur n'arrête pas les autres) :

| Tâche                  | Fréquence      | Code                                                                                                                                                                                                                                       |
| ---------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `heartbeat`            | 30 s           | `worker_heartbeats` ; le web en déduit si le worker vit                                                                                                                                                                                    |
| `system-health`        | 5 min          | `src/lib/system/health.ts` : base, disque, sauvegarde, test de restauration, connecteurs ; alerte aux changements d'état                                                                                                                   |
| `connectors`           | 1 min          | `src/connectors/runner.ts` pour chaque connecteur dû (envoi des changements locaux d'abord, puis lecture)                                                                                                                                  |
| `connector-push`       | 30 s + réveil  | Boîtes d'envoi des connecteurs : Apple Calendar, contacts iCloud, mails (réponses, rangement, pièces jointes à ranger), fermetures du méga hub, fichiers envoyés à Paperless, catégories et synchro bancaire d'Actual (`runConnectorPush`) |
| `mail-triage`          | 2 min + réveil | Tri des mails en attente (`src/domains/mail/triage.ts`)                                                                                                                                                                                    |
| `finance-classify`     | 5 min + réveil | Classement des transactions par Claude (`src/domains/finances/classify.ts`), réveillé quand une lecture d'Actual apporte des transactions                                                                                                  |
| `automations-events`   | 30 s + réveil  | Règles qui réagissent au journal (`processAutomationEvents`)                                                                                                                                                                               |
| `automations-schedule` | 1 min          | Règles programmées ou demandées (« Lancer maintenant ») : briefing, revue, digest, préparation, échéances…                                                                                                                                 |
| `calendar-occurrences` | 24 h           | Prolonge la fenêtre des occurrences des séries répétées                                                                                                                                                                                    |
| `strava-cache`         | 1 h            | Efface du cache de Strava ce qui a plus de 7 jours, même Strava coupé (accord de l'API, [ADR 0028](decisions/0028-sport-apple-sante-et-strava.md))                                                                                         |
| `notifications-push`   | 30 s + réveil  | Lit le journal, pousse les alertes `warning`/`critical`                                                                                                                                                                                    |
| `housekeeping`         | 24 h           | Vieilles notifications lues, suivis de synchronisation et d'automatisations, états OAuth, propositions expirées, sessions                                                                                                                  |

Le réveil passe par `LISTEN sylas_events` (`src/lib/events/listen.ts`), avec reconnexion automatique ; ce n'est qu'un raccourci, la lecture périodique reste la garantie. Au démarrage, le worker installe le catalogue des règles et place le curseur des automatisations au bout du journal (`startAutomations`). Les tâches d'un module coupé ne tournent pas.

## Interface

- App Router de Next.js 16 ; toutes les pages sont dynamiques (données personnelles, CSP à nonce).
- Groupes de routes : `(public)` pour `/connexion` et `/installation`, `(owner)` pour tout le reste.
- Composants serveur par défaut ; composants client seulement pour l'interactif (`"use client"`).
- Design system « clair et calme » sans bibliothèque : [DESIGN.md](DESIGN.md) (ADR 0012 et 0036).
- PWA : `src/app/manifest.ts` et `public/sw.js` (notifications ; depuis le lot 19, la page `/hors-ligne` et ses fichiers de code en cache, jamais une donnée ni une route `/api`). La copie hors ligne vit chiffrée dans IndexedDB ([ADR 0049](decisions/0049-hors-ligne-v1.md)).

## Tests

| Niveau       | Dossier             | Ce qui est vérifié                                                                                                                                                                                                                                                          |
| ------------ | ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unitaire     | `tests/unit`        | Fonctions pures : configuration, chiffrement, catalogues, planificateur, CSP, QR, TOTP                                                                                                                                                                                      |
| Intégration  | `tests/integration` | Contre PostgreSQL 18 : migrations, journal sans trou, audit en ajout seul, éléments et liens, recherche française, sécurité du compte, notifications, santé, connecteurs ; lot 2 contre de faux services (Claude, Gmail, Graph, application du contrat, GitHub, Open-Meteo) |
| Bout en bout | `tests/e2e`         | Chrome + authentificateur WebAuthn virtuel : installation, TOTP, passkey, page Aujourd'hui et menu latéral, ⌘K, reconnexions ; tâches et agenda ; mails, assistant, Siri, automatisations, méga hub ; axe                                                                   |

Détails : [tests/README.md](../tests/README.md).
