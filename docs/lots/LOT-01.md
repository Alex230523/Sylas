# Lot 01 — Agenda et tâches

- **Branche** : `lot-01-agenda-taches` (empilée sur `lot-00-socle` : elle se fusionne après la recette du lot 00)
- **Livré le** : 1er novembre 2026, pour recette
- **Modules** : Cockpit (difficulté 2/5), Agenda (3/5), Tâches (3/5) — urgence 5/5 tous les trois
- **Plan directeur** : « Agenda : extension d'Apple Calendar dans les deux sens, couleurs par contexte, tâches liées aux événements. Tâches : urgence calculée, vues Aujourd'hui / Par contexte / En attente, récurrences, capture rapide. Cockpit : agenda du jour, trois priorités. »
- **Choix d'Alex au démarrage** (1er novembre 2026) : écriture dans Apple Calendar **dans les deux sens, partout** (ajout, modification, suppression), toujours déclenchée par une action d'Alex ; import Notion **par l'API Notion**, script rejouable avec un jeton en lecture seule.

## Périmètre livré

| Fonction                                                                                | Où dans le code                                                                                | Où dans l'interface                        |
| --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------ |
| Tâches : état, importance, échéance (+ heure), « à faire le », durée, rubrique          | `src/domains/tasks/tasks.ts`, migration 0008                                                   | `/taches`, fiche `/taches/[id]`            |
| Urgence calculée (échéance × importance)                                                | `src/domains/tasks/urgency.ts`                                                                 | Badge de chaque tâche, tri des vues        |
| Vues Aujourd'hui, À trier, Par contexte, À venir, En attente, Un jour peut-être, Faites | `listTasks` / `countTaskViews` (`tasks.ts`)                                                    | Onglets de `/taches`                       |
| Sous-tâches, récurrences (la suivante naît quand la tâche est faite)                    | `tasks.ts`, `recurrence.ts`, `recurrence-rules.ts`                                             | Fiche d'une tâche                          |
| Projets et sous-projets                                                                 | `src/domains/tasks/projects.ts`                                                                | `/taches/projets`                          |
| Catégories (menu déroulant)                                                             | `src/domains/tasks/categories.ts`                                                              | Réglages › Tâches                          |
| Saisie rapide en français (« demain 14h #pret !haute ~30min »)                          | `src/domains/tasks/quick-add.ts`                                                               | `/taches`, cockpit                         |
| Capture par Raccourci iOS (« Dis Siri, note dans SYLAS »)                               | `src/domains/tasks/capture.ts`, `src/app/api/capture`                                          | Réglages › Raccourcis iOS                  |
| Échéances récurrentes (AG, UBO, assurances, licences…)                                  | `src/domains/tasks/deadlines.ts`, tâche du worker                                              | Réglages › Tâches                          |
| Agenda dans les deux sens avec Apple Calendar                                           | `src/domains/calendar/*`, `src/connectors/icloud-caldav.ts`, `src/connectors/caldav/remote.ts` | `/agenda`, fiche `/agenda/evenements/[id]` |
| Couleurs par contexte (un contexte par calendrier)                                      | `src/domains/calendar/calendars.ts`                                                            | Réglages › Agenda                          |
| Calendrier Powerchair Manager (abonnement en lecture)                                   | `src/connectors/pcm-calendar.ts`                                                               | Réglages › Agenda                          |
| Glisser une tâche dans un créneau (et alternative au clavier)                           | `src/automations/plan-task.ts`, `src/components/calendar/week-planner.tsx`                     | `/agenda`, fiche d'une tâche               |
| Tâches de préparation et de suivi depuis des modèles (« Match Tigerstorm »)             | `src/domains/tasks/templates.ts`, `src/automations/event-preparation.ts`                       | Réglages › Tâches ; fiche d'un événement   |
| Cockpit : aujourd'hui, semaine, trois priorités, capture rapide                         | `src/app/(owner)/page.tsx`                                                                     | `/`                                        |
| Import Notion (Task Manager, Projects & Tasks, Urgent, To Do later, Lore)               | `src/connectors/notion/*`, `scripts/import-notion.ts`                                          | Console : `npm run import:notion`          |

## Décisions prises dans ce lot

- [ADR 0014](../decisions/0014-agenda-deux-sens.md) — Agenda synchronisé dans les deux sens : copie locale, boîte d'envoi, écritures conditionnelles (ETag), la version d'Apple Calendar gagne en cas de conflit et Alex est prévenu.
- [ADR 0015](../decisions/0015-jetons-de-capture.md) — Jetons de capture pour les Raccourcis iOS : un jeton ne sert qu'à ajouter une tâche « à trier ».
- [ADR 0016](../decisions/0016-import-notion.md) — Import Notion par l'API, en lecture seule, rejouable sans écraser ce qu'Alex a modifié dans SYLAS.
- Le cadre des connecteurs (ADR 0006) gagne une étape facultative `push` pour les connecteurs à double sens, exécutée sous le même verrou que la lecture.

## Modèle de données

- **0008_tasks** : `task_categories`, `projects`, `tasks`, `task_templates`, `task_template_steps`, `task_template_applications`, `recurring_deadlines`, `recurring_deadline_tasks`, `capture_tokens`. Deux modèles fournis : « Match Tigerstorm » (actif) et « Réunion » (coupé).
- **0009_calendar** : `calendars`, `calendar_events` (objet iCalendar complet gardé tel quel), `calendar_occurrences` (fenêtre de −90 à +400 jours), `calendar_outbox` (boîte d'envoi).
- Nouveaux types et relations du socle : élément `project` (Projet), relation `planned_in` (« Planifiée dans » / « Créneau de ») ; nouveaux événements `task.*`, `calendar.*`, `automation.*`, `import.notion_completed` ; nouvelles actions d'audit (jetons, compte iCloud, réglages de calendrier, relance d'envoi, import Notion).

Détail par table : [ARCHITECTURE.md](../ARCHITECTURE.md#modèle-de-données-lot-01) et les README de [src/domains/tasks](../../src/domains/tasks/README.md) et [src/domains/calendar](../../src/domains/calendar/README.md).

## Ce qui n'est volontairement pas dans ce lot

- **Photo d'un ticket, tri par l'IA** des captures : lot 2 (l'IA). Au lot 1, une capture est une phrase rangée « à trier ».
- **Météo** et **briefing du matin** dans le cockpit : lot 2, avec l'automatisation « Briefing du matin ».
- **Modifier une seule occurrence** d'un événement répété, ou l'horaire d'une série : à faire dans Apple Calendar (voir Limites). SYLAS modifie le titre, le lieu et les notes d'une série, et peut la supprimer entière.
- **Créneaux proposés automatiquement** (« Semaine planifiée », « Tâche → créneau ») : lot 2, ils demandent la validation d'Alex.
- **Invitations** (participants, réponses) : SYLAS les conserve dans l'objet iCalendar mais ne les affiche ni ne les modifie.
- **Liste « Lore »** : importée comme objectifs (élément `goal`, liste `lore`) ; leur écran arrive avec le module Hall of Fame (lot 6). Ils sont déjà trouvables par ⌘K.

## Limites connues

- iCloud n'accepte les applications tierces que par un **mot de passe d'application** (double authentification du compte Apple obligatoire).
- Un TZID inconnu de la base des fuseaux (nom Windows d'une invitation Outlook, par exemple) est lu à l'heure de Bruxelles.
- ~~Une suppression faite dans SYLAS sur un événement répété supprime **toute la série**.~~ Corrigé le 9 décembre 2026 : une date, ou cette date et les suivantes, se suppriment seules ([évolution](../evolutions/2026-12-09-b-agenda-une-date-d-une-serie.md)).
- ~~Un conflit (même événement modifié des deux côtés avant l'envoi) garde la version d'Apple Calendar : la modification faite dans SYLAS est perdue, et une notification le dit.~~ Corrigé le 9 décembre 2026 ([évolution](../evolutions/2026-12-09-e-agenda-conflit.md)) : la modification attend 30 jours sur la fiche de l'événement, qui montre les deux versions côte à côte.
- Après 10 essais d'envoi en échec (iCloud injoignable), un changement attend un « Réessayer » dans Réglages › Agenda ; il reste visible dans SYLAS en attendant.
- Le glisser-déposer se fait à la souris (grand écran) ; sur iPhone, le bouton « Planifier » fait la même chose.
- Le flux de Powerchair Manager est lu toutes les heures (« Synchroniser maintenant » pour forcer).

## Recette

Liste complète : [VERIFICATION-01.md](../recette/VERIFICATION-01.md).
