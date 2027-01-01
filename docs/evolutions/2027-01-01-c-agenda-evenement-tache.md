# Agenda : un événement devient une tâche, et inversement

- **Date** : 1er janvier 2027
- **Branche** : `claude/agenda-evenement-tache`, partie de `main` à `038c4de6`
- **Demande d'Alex** (30/12, maquette validée le 01/01) : « Dans agenda, pouvoir changer un event en tâche et inversement. » Règle du 01/01 : ne jamais supprimer de fonctionnalité.

## Ce qui change

- Dans la fenêtre d'un bloc de l'agenda et sur la fiche d'un événement (panneau « Modifier ») : **« Transformer en tâche »** sur un événement, **« Transformer en événement »** sur le créneau d'une tâche.
- Sur la fiche d'une tâche (panneau « Créneau dans l'agenda ») : « Transformer en événement ». Sans créneau, une petite fenêtre demande le jour, l'heure et la durée.
- Le bloc ne bouge pas : même créneau, même entrée dans Apple Calendar, mêmes liens (liste de courses, habitude, casquette, personnes, tâches liées, mails).

## Comment ça marche

Une tâche placée dans l'agenda est déjà une tâche **et** son créneau, un événement relié par « Planifiée dans ». Changer de nature ne détruit donc rien :

- **événement → tâche** : une tâche neuve reprend le titre, les notes, la casquette et la durée ; l'événement devient son créneau. Le bloc gagne sa case à cocher.
- **tâche → événement** : le créneau redevient un événement ordinaire ; la tâche est **archivée, jamais supprimée**, et l'événement garde un lien « Créé depuis » vers elle (son projet et ses liens y restent).

## Ce qui ne se transforme pas (la raison est écrite à la place du bouton)

- une série répétée, une journée entière, un calendrier en lecture seule ;
- le rendez-vous d'une séance de sport prévue ou d'un objectif de course : son lien avec Sport serait cassé ;
- une tâche répétée, une tâche terminée, une tâche qui a encore des sous-tâches ouvertes (elles seraient archivées avec elle).

## Écarts avec la maquette

- La maquette disait « l'événement quitte Apple Calendar » : il y **reste**, comme le créneau de toute tâche placée. C'est ce qui permet de ne perdre aucun lien.
- Pas d'« annuler pendant 10 secondes » ni de clic droit : le bouton inverse défait le geste.

## Comment c'est fait

- `src/automations/event-task.ts` : `eventNature`, `eventToTask`, `taskToEvent` (tout ou rien, dans une transaction).
- Actions `calendar.event.to_task` et `tasks.to_event` (sur validation pour un agent, ADR 0050) ; routes `POST /api/calendar/events/:id/tache` et `POST /api/tasks/:id/evenement`.
- Événements `calendar.event_became_task` et `calendar.task_became_event` (identifiants seulement).
- `src/components/calendar/nature-switch.tsx`. Aucune migration.

## Tests

- Intégration : `tests/integration/calendar.integration.ts` (les deux sens, l'aller-retour, les refus).
- Bout en bout : `tests/e2e/agenda-nature.spec.ts` (projet `agenda-nature`).
