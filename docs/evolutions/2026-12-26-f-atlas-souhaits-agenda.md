# Atlas — les souhaits comparés à l'agenda (26/12/2026)

Suite de [la liste de souhaits](2026-12-25-e-atlas-souhaits.md). Branche `claude/atlas-souhaits-agenda`.

## Ce qui change

- **Voyages › Souhaits** : une colonne « Agenda » pour chaque souhait qui vise une année. Elle dit la plus longue suite de jours libres dans la période visée et, si le souhait dit sa durée, si elle y **tient** ou non.
- **Fiche d'un lieu souhaité** : la même chose en une phrase — période, jours déjà pris (par d'autres voyages, par l'agenda), plus longue suite libre.

## Règles

- **Période visée** : la saison de l'année dite (printemps mars–mai, été juin–août, automne septembre–novembre, hiver de décembre de l'année d'avant à fin février), ou l'année entière sans saison. Une période commencée ne compte qu'à partir d'aujourd'hui ; une période finie s'écrit « période passée ».
- **Sans année visée : un tiret.** Jamais « libre » par défaut.
- **Ce qui prend un jour** : un autre voyage daté ; un événement de l'agenda de **plus d'une journée**, non annulé, d'un calendrier affiché. Les jours sont ceux de Bruxelles ; un jour pris deux fois compte une fois.
- **Ce qui n'en prend pas** : un rendez-vous, une journée entière seule (anniversaire, jour férié), une soirée qui passe minuit, un événement annulé, un voyage sans dates ou retiré.
- **C'est une estimation, et les écrans le disent** : rien n'est su du travail ni des congés qui ne sont pas dans l'agenda.
- **Module Agenda éteint** : l'agenda n'est pas lu, seuls les voyages comptent, et la page le dit.
- Seuls les souhaits encore ouverts sont comparés ; un souhait devenu un voyage ne l'est plus, et son voyage daté prend des jours aux autres.
- **Seules des dates sont lues** : aucun titre ni lieu d'événement. Rien n'est écrit.

## Comment

- `src/domains/travel/wish-calendar.ts` (pur) : `wishWindow`, `compareWithCalendar`, `wishCalendarLabel`.
- `wishesCalendar` dans `src/domains/travel/wishes.ts` : lit les dates des voyages et des occurrences de l'agenda.
- Pas de migration, d'action, de route ni de dépendance.

## Ce que ce lot ne fait pas

- Trier les souhaits par l'agenda ; proposer des dates ; poser un événement dans l'agenda.
- Compter week-ends, jours fériés, congés ou travail.
- Les séries récurrentes de plusieurs jours au-delà de la fenêtre calculée par l'agenda (400 jours) ne sont pas vues.
- La comparaison dans l'assistant et dans l'export.
