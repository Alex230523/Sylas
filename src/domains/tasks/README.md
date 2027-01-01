# `src/domains/tasks` — module Tâches (lot 1)

Le gestionnaire de tâches de SYLAS : tâches, sous-tâches, projets, catégories, urgence calculée, récurrences, saisie rapide en français, capture par Raccourci iOS, échéances récurrentes et modèles de préparation/suivi. Cahier des charges : [docs/cahier-des-charges/taches.md](../../../docs/cahier-des-charges/taches.md).

TypeScript pur comme tout le cœur (ADR 0002) : aucune importation de Next.js ou React.

## Fichiers

| Fichier               | Rôle                                                                                                                                                                                                                                                | Pur ?     |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| `tasks.ts`            | Créer, modifier, changer l'état (sous-tâches et occurrence suivante), archiver ; vues et compteurs ; priorités ; « Reporter » une tâche (`postponeTask` : une tâche répétée ne déplace que cette occurrence, plan unique 22)                        | non       |
| `focus.ts`            | Séances de concentration (plan unique 24) : commencer (une seule ouverte, l'ancienne « remplacée »), pause, reprise, « + 10 min », fin explicite unique (« Terminé » coche la tâche dans la même transaction) ; ce qui est arrivé pendant la séance |
| `compose.ts`          | Tâche détaillée : personnes de Contacts (« Concerne ») et sous-tâches avec date, durée, personne, d'un coup                                                                                                                                         | non       |
| `projects.ts`         | Projets et sous-projets (un niveau), avancement ; dossier facultatif (date de dépôt, montant demandé, plan unique 21)                                                                                                                               | non       |
| `categories.ts`       | Catégories du menu déroulant                                                                                                                                                                                                                        | non       |
| `templates.ts`        | Modèles de préparation/suivi : réglages, et application à une occurrence d'événement (une seule fois)                                                                                                                                               | non       |
| `deadlines.ts`        | Échéances récurrentes : réglages, et création des tâches `leadDays` jours avant (tâche du worker)                                                                                                                                                   | non       |
| `legal-review.ts`     | Veille légale de janvier (ADR 0084) : noter un passage du contrôle fait par un agent, en prévenir Alex, et rappeler fin janvier qu'aucun passage n'a eu lieu                                                                                        |
| `day-review.ts`       | Point de fin de journée (29/12/2026) : tâches prévues aujourd'hui, ce qui reste à confirmer, quand le point s'affiche                                                                                                                               | en partie |
| `capture.ts`          | Jetons de capture (empreinte SHA-256) et transformation d'une phrase en tâche « à trier »                                                                                                                                                           | non       |
| `urgency.ts`          | Urgence = poids de l'importance × facteur de temps (barème dans le cahier des charges)                                                                                                                                                              | oui       |
| `quick-add.ts`        | Analyse d'une phrase française (dates, heures, #contexte, @catégorie, !importance, ~durée, répétition)                                                                                                                                              | oui       |
| `recurrence-rules.ts` | Sous-ensemble RRULE accepté, écriture canonique, description en français (utilisable dans le navigateur)                                                                                                                                            | oui       |
| `recurrence.ts`       | Prochaine date d'une répétition (ical.js ; fin de mois respectée pour « chaque mois »)                                                                                                                                                              | oui       |
| `template-match.ts`   | Un modèle s'applique-t-il à un événement (mot-clé entier, contexte, annulé) ?                                                                                                                                                                       | oui       |

## Tables (migration 0008)

| Table                        | Contenu                                                                                                                                                                                                                                    |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `tasks`                      | Une ligne par tâche (clé = `items.id`) : état, importance, échéance (+ heure), « à faire le », durée, rubrique, répétition, parent, projet, catégorie ; date de la série d'une occurrence reportée seule (`series_due_on`, migration 0064) |
| `projects`                   | Une ligne par projet (clé = `items.id`) : parent éventuel, état ; date de dépôt et montant demandé d'un dossier (migration 0063)                                                                                                           |
| `task_categories`            | Catégories (identifiant, libellé, ordre, archivage)                                                                                                                                                                                        |
| `task_templates` / `_steps`  | Modèles et leurs étapes (titre, décalage en jours, importance)                                                                                                                                                                             |
| `task_template_applications` | Mémoire des applications (modèle, événement, début) : jamais deux fois                                                                                                                                                                     |
| `recurring_deadlines`        | Échéances récurrentes (première date, règle, délai de préparation)                                                                                                                                                                         |
| `recurring_deadline_tasks`   | Tâche créée pour chaque date d'échéance : jamais deux fois                                                                                                                                                                                 |
| `focus_sessions`             | Plan unique 24 (migration 0066) : une séance de concentration, son échéance absolue quand elle tourne, ses secondes figées en pause, sa fin (`done`, `stopped`, `replaced`) ; une seule ouverte à la fois                                  |
| `capture_tokens`             | Jetons des Raccourcis iOS (empreinte, 4 derniers caractères, dates, révocation)                                                                                                                                                            |

Le titre, les notes (`items.summary`), le contexte et la recherche ⌘K d'une tâche ou d'un projet sont dans `items`.

## États d'une tâche

`inbox` (à trier) → `todo` (à faire) ↔ `in_progress` (en cours) ; `waiting` (en attente de quelqu'un), `someday` (un jour peut-être) ; `done` (faite), `cancelled` (abandonnée). `completed_at` est rempli exactement pour les deux derniers (contrainte SQL).

Terminer une tâche :

1. termine ses sous-tâches encore ouvertes ;
2. si elle se répète et n'était pas déjà terminée, crée la suivante (mêmes champs, sous-tâches remises à faire), reliée par « Créé depuis » ;
3. émet `task.status_changed` puis `task.completed { recurring, nextTaskId }`.

À l'inverse (17 décembre), quand la dernière sous-tâche ouverte d'une tâche est **faite**, la tâche se coche seule (une sous-tâche abandonnée ne la retient pas, mais n'en déclenche pas la fin non plus).

Lectures ajoutées le 17 décembre : `listUnscheduledTasks` (le carnet de l'agenda : tâches actives sans jour à venir ni heure, les sans-échéance d'abord) et `taskKpis` (à faire, en retard, faites cette semaine et ce mois, temps restant estimé, et par projet les mêmes chiffres sur 30 jours).

## Événements émis

`item.created`, `item.updated` (UN événement par action, liste des champs changés), `item.archived`, `task.status_changed`, `task.completed`, `task.captured`, `focus.started`, `focus.changed`, `focus.ended` (identifiants, durée, issue ; jamais le titre), `automation.template_applied`, `automation.deadline_task_created`, `deadline.changed` (échéance ajoutée, modifiée ou retirée), `task_category.changed`, `task_template.changed` (modèle ajouté, modifié, activé, coupé ou retiré), `link.created`. Aucune charge utile ne contient de titre (règle du journal).

## Interface et routes

Pages `src/app/(owner)/taches/**`, réglages `reglages/taches` et `reglages/raccourcis`, composants `src/components/tasks/*` ; routes `src/app/api/tasks/**`, `concentration/**`, `projects/**`, `task-categories/**`, `task-templates/**`, `recurring-deadlines/**`, `capture-tokens/**`, `capture`.

## Tests

`tests/unit/tasks.test.ts` (urgence, saisie rapide, répétitions, heures de Bruxelles, modèles) et `tests/integration/tasks.integration.ts` (vues, états, récurrences, projets, modèles, échéances, jetons), `tests/integration/tasks-compose.integration.ts` (tâche détaillée, fin par la dernière sous-tâche, carnet, chiffres).
