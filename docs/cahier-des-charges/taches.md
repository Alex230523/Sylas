# Tâches

| Lot | Difficulté | Urgence | État                       | Identifiant |
| --- | ---------- | ------- | -------------------------- | ----------- |
| 1   | 3/5        | 5/5     | Livré, en recette (lot 01) | `taches`    |

Le gestionnaire de tâches de SYLAS, relié à l'agenda, aux mails et aux hubs business.

## Fonctionnalités

- Catégories en menu déroulant. — **Livré** (Réglages › Tâches ; Administratif, Appels, Courses, Achats, Maison au départ).
- Urgence calculée (échéance × importance). — **Livré** (barème ci-dessous).
- Vues Aujourd'hui / Par contexte / En attente / Un jour peut-être. — **Livré**, plus « À trier » (captures), « À venir » (14 jours) et « Faites » (30 jours), qui montre depuis le 9 décembre 2026 les tâches faites par semaine sur 8 semaines (barres).
- Récurrences et sous-tâches. — **Livré**.
- Créées et fermées par les mails et les actions d'Alex. — **Livré** (lot 2 : « Mail → tâche », « En attente de réponse », « Tâche fermée par l'action », propositions de l'assistant).
- Liées aux événements de l'agenda (préparation, suivi). — **Livré** (modèles, tâche liée depuis un événement, créneau).
- Capture rapide (Siri, partage iOS, photo). — Siri et partage : **livré** (texte et lien), rangés par l'IA au lot 2 (« Tri des captures ») ; photo d'un ticket : avec Documents (lot 3).
- Projets et sous-projets, rubriques dans un projet (reprise de la structure Notion). — **Livré**.
- Tâche détaillée (demande du 17 décembre 2026) : projet, casquette, échéance avec heure, temps requis, importance, personnes de Contacts, notes et sous-tâches (chacune avec sa date, son temps et sa personne) ; seul le titre est obligatoire. La tâche se coche quand sa dernière sous-tâche est faite. — **Livré** (« Tâche détaillée » sous la saisie rapide).
- Chiffres des tâches : à faire, en retard, faites (semaine, mois), temps restant estimé, et par projet le temps restant et le temps passé sur 30 jours (d'après les durées estimées). — **Livré** (bloc « Chiffres » en bas de la page Tâches).
- Périodes de flow dans l'agenda (bloc récurrent rempli à la main ou sur proposition de SYLAS). — **Livré** (voir le cahier de l'Agenda).

## Données et connecteurs

SYLAS, mails, agenda, Raccourcis iOS ; import Notion (Task Manager, Projects & Tasks ; listes Urgent, To Do later, Lore) — **livré** (`npm run import:notion`, [runbook](../runbooks/importer-depuis-notion.md)).

## Automatisations

| Automatisation            | Déclencheur → résultat                                                                                                                                                  | Lot | État                                                          |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- | ------------------------------------------------------------- |
| Capture rapide            | « Dis Siri, note dans SYLAS… », partage iOS, photo d'un ticket → l'IA range en tâche, note ou document                                                                  | 1   | Texte et lien livrés, rangés par l'IA (lot 2) ; photo : lot 3 |
| Échéances récurrentes     | Obligations datées (AG et comptes annuels des ASBL, registre UBO, assurances, licences Sportéa et BPCF, impôts, carte d'identité) → tâche créée quelques semaines avant | 1   | Livré (dates saisies par Alex, aucune date inventée)          |
| Mail → tâche              | Mail « action requise » → tâche avec échéance extraite, liée au mail, au contact et au business                                                                         | 2   | Livré (lien au contact : CRM, lot 3)                          |
| En attente de réponse     | Demande envoyée → suivi « en attente » ; relance proposée après le délai du projet (5 jours sinon) ; fermé seul quand tous ont répondu                                  | 2   | Livré (« Suivre la réponse » à l'envoi)                       |
| Tâche fermée par l'action | Réponse au mail ou rendez-vous passé → la tâche liée passe à « fait », ou SYLAS demande                                                                                 | 2   | Livré                                                         |

## Urgence

Urgence = **poids de l'importance × facteur de temps**, recalculée à chaque affichage (`src/domains/tasks/urgency.ts`, testée dans `tests/unit/tasks.test.ts`).

| Importance | Poids |     | Échéance          | Facteur                              |
| ---------- | ----- | --- | ----------------- | ------------------------------------ |
| Basse      | 1     |     | Aucune            | 1 (2,5 si prévue aujourd'hui)        |
| Normale    | 2     |     | En retard         | 4 + 0,15 par jour (plafond 14 jours) |
| Haute      | 3,5   |     | Aujourd'hui       | 4                                    |
| Critique   | 5     |     | Demain            | 3                                    |
|            |       |     | Dans 2 à 3 jours  | 2,5                                  |
|            |       |     | Dans 4 à 7 jours  | 2                                    |
|            |       |     | Dans 8 à 14 jours | 1,5                                  |
|            |       |     | Plus tard         | 1                                    |

« En attente » divise le score par 2, « Un jour peut-être » par 4. Niveaux affichés : critique ≥ 12, haute ≥ 7, moyenne ≥ 4, basse sinon. Exemple : une tâche normale pour aujourd'hui = 2 × 4 = 8 (haute).

## Saisie rapide

Une phrase suffit, partout (page Tâches, cockpit, Raccourci) : « Appeler le comptable demain 14h #pret @appels !haute ~30min ». Reconnu : dates (aujourd'hui, ce soir, demain matin, lundi, semaine prochaine, dans 3 jours, le 15, 15/11, 3 décembre 2027, fin du mois), heures (14h, 14h30, 14:30, midi), `#contexte`, `@catégorie`, `!basse`…`!critique`, `!!`, `~durée`, répétitions (« tous les lundis », « toutes les 2 semaines », « chaque mois »). Le reste devient le titre ; un `#mot` inconnu reste dans le titre.

## Éléments

Types inscrits dans la table `items` (catalogue `src/lib/items/kinds.ts`) : `task` (Tâche), `project` (Projet).

## Liens avec les autres modules

Agenda (préparation, suivi, créneau), Mails, CRM, Méga hub, Notes, Homestead.

## Contrat du module

Détail technique : [src/domains/tasks/README.md](../../src/domains/tasks/README.md).

- **Tables** (migration 0008) : `task_categories`, `projects` (date de dépôt et montant demandé d'un dossier : migration 0063, plan unique 21), `tasks.series_due_on` (occurrence reportée seule : migration 0064, plan unique 22), `tasks`, `task_templates`, `task_template_steps`, `task_template_applications`, `recurring_deadlines`, `recurring_deadline_tasks`, `capture_tokens`.
- **Événements émis** : `item.created` / `item.updated` / `item.archived` (socle), `task.status_changed`, `task.completed` (avec l'identifiant de la suivante si récurrente), `task.captured`, `automation.template_applied`, `automation.deadline_task_created`, `deadline.changed` (échéance ajoutée, modifiée ou retirée), `task_category.changed`, `task_template.changed` (modèle ajouté, modifié, activé, coupé ou retiré), `link.created` (sous-tâche suivante, préparation, créneau).
- **Événements écoutés** : aucun (les modèles lisent l'agenda par sa fonction publique, toutes les 10 minutes).
- **Écrans** : `/taches` (vues), `/taches/[id]`, `/taches/projets`, `/taches/projets/[id]`, Réglages › Tâches, Réglages › Raccourcis iOS, widgets du cockpit.
- **Routes** : `/api/tasks`, `/api/tasks/quick`, `/api/tasks/[id]`, `/api/tasks/[id]/plan`, `/api/tasks/[id]/reporter` (plan unique 22 : une tâche répétée ne déplace que cette occurrence), `/api/projects`, `/api/task-categories`, `/api/task-templates`, `/api/recurring-deadlines`, `/api/capture-tokens`, `/api/capture` (jeton).
- **Tests** : `tests/unit/tasks.test.ts`, `tests/integration/tasks.integration.ts`, `tests/integration/notion-import.integration.ts`, parcours E2E « tâches », « projets », « raccourci iOS ».
- **Recette** : [VERIFICATION-01.md](../recette/VERIFICATION-01.md).
