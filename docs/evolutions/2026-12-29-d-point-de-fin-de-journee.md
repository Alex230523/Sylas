# 2026-12-29 — D — Point de fin de journée

Maquette validée par Alex le 29/12 : en fin de journée, SYLAS demande pour chaque tâche prévue aujourd'hui si elle est faite, sinon à quel jour la reporter.

## Ce qui change

- **Règle « Point de fin de journée »** (`point-de-fin-de-journee`, catalogue des automatisations) : chaque jour à 18 h 30 par défaut, s'il reste des tâches d'aujourd'hui pas faites, une notification sans titre de tâche (« 3 tâches d'aujourd'hui à confirmer »), envoyée aussi sur l'iPhone, une seule par jour. L'interrupteur et l'heure se règlent dans Automatisations, comme toute règle.
- **Page Aujourd'hui** : à partir de l'heure de la règle, le panneau « Ta journée » (`DayReview`) liste les tâches prévues aujourd'hui. « Faite » coche ; « Demain », « Autre jour », « Au carnet » reportent ; « Tout ce qui reste : à demain » ; « Plus tard » replie jusqu'au prochain passage sur la page. Le choix s'affiche au clic. Quand tout est confirmé, le panneau se retire.
- **Reporter** : `moveTaskToDay` (`src/automations/plan-task.ts`), action `tasks.move_day` (sur validation pour une IA), route `POST /api/tasks/:id/jour`. La tâche change de jour, quitte sa période de flow et perd ses créneaux à venir. Différent de `tasks.postpone` (plan unique 22), qui déplace l'échéance.
- `src/domains/tasks/day-review.ts` : `listDayReview`, `pendingReview`, `dayReviewDue`.

Aucune migration, aucune dépendance.

## Limites

- Pas de réglage dédié dans Réglages › Tâches : l'heure se change dans Automatisations.
- « Plus tard » ne se souvient pas d'un appareil à l'autre : le panneau revient à la prochaine ouverture de la page.
- Le panneau ne dit pas où était la tâche (créneau, période) : il le dira quand la PR de l'agenda (#315) sera fusionnée.
- Si rien n'est répondu, rien n'est reporté : les tâches restent en retard, comme avant.

## Tests

Unitaires `day-review` ; intégration `automations` (essai à blanc, une notification par jour, report, refus) ; bout en bout `cases-immediates` (« Faite », « Demain », accessibilité, retrait du panneau).
