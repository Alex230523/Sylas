# 2026-12-29 — C — Agenda : tâches distinctes des événements, carnet commun

Maquette validée par Alex le 29/12 (« Agenda · tâches, événements et carnet commun »).

## Ce qui change

- **Allure** : le créneau d'une tâche est un bloc blanc en pointillés avec un rond (`data-kind="task"`), vert et barré quand la tâche est faite (`doneTaskSlots`).
- **Chevauchements** : le créneau d'une tâche ne compte plus dans les chevauchements de la semaine, ni quand on déplace un rendez-vous dessus. Deux rendez-vous restent signalés. Le carnet ne dit plus « Tu as déjà… » avant de placer une tâche.
- **Filtre** « Tout · Événements · Tâches » (`data-show` sur `.planner`), côté navigateur.
- **Une tâche, un seul endroit** :
  - `planTaskInCalendar` déplace le créneau à venir de TOUTE tâche (avant : foyer seulement) et la sort de sa période de flow ;
  - `assignTaskToFlow` retire les créneaux à venir de la tâche.
- **Carnet** : onglets « À placer » et « Dans l'agenda » (`listPlacedTasks`, `src/domains/calendar/placed.ts`), recherche, lien « Voir » (`/agenda?vue=jour&jour=…#tache-<id>`).

Aucune migration, aucune dépendance.

## Ajouté le soir même (demande d'Alex)

- **La case du bloc est un vrai bouton** (`TaskCheck`) : la tâche se coche et se décoche depuis la grille, la ligne « Journée » et la liste du téléphone ; l'état s'affiche au clic.
- **Une tâche « ce jour-là, sans heure »** a sa ligne dans « Journée » (`DayTask`), glissable vers le carnet.
- **« Voir »** entoure la tâche sur place si elle est à l'écran ; sinon il ouvre son jour, où `TargetMark` l'entoure.

## Limites

- Les doublons déjà présents (une tâche avec deux créneaux à venir, ou un créneau et une période) ne sont pas nettoyés : ils se résorbent quand la tâche est replacée ou remise au carnet.
- Une tâche d'une période de flow n'a pas de case dans sa bande : on la coche depuis sa fiche.

## Tests

Unitaires `carnet-places` ; intégration `categories-modules` (un seul créneau, créneau ↔ période, jour seul, tâche faite) et `calendar` (retour au carnet) ; bout en bout `socle` (allure, onglet « Dans l'agenda », recherche, filtre, période de flow).
