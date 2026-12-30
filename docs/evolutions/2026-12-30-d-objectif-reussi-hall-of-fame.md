# 30 décembre 2026 (d) — Objectif réussi : SYLAS propose de l'ajouter au Hall of Fame

Demande d'Alex (29/12) : « Quand objectif réussi, proposer de mettre dans Hall of Fame. » Maquette validée : « Conseiller par IA, version 2 », bloc « Après la course, si l'objectif est réussi ».

## Ce qui change

- Quand un objectif sportif est **réussi** et que son option Hall of Fame n'est pas cochée, un bandeau « Objectif réussi » apparaît dans Sport › Aperçu, dans Course (objectifs de course) et sur la fiche de l'objectif : « 10 km de Fictiville · en 51 min 42 s, 18 s sous ton objectif ».
  - **« Ajouter au Hall of Fame »** coche l'option de la fiche : le trophée est créé, une seule fois (même chemin qu'avant).
  - **« Plus tard »** retire la proposition pour de bon ; l'option reste dans la fiche.
- « Réussi » veut dire : une course dont le résultat est **confirmé** et tient le temps visé (ou sans temps visé), ou un objectif de volume atteint. Une course courue au-dessus du temps visé n'est pas proposée ; elle peut toujours s'inscrire depuis la fiche.
- Sans IA : la règle est locale (`hallProposal`, pur).

## Technique

- `sport_goals.hall_declined_at` (migration `202612300241_objectif_hall_propose`) ; `hallDeclined` dans la lecture et la modification d'un objectif (action `sport.goal.update` existante).
- `src/components/sport/goal-hall-proposal.tsx`.

## Vérifié

- Unitaires : `tests/unit/objectif-reussi-hall.test.ts`.
- Bout en bout : `tests/e2e/lot-05.spec.ts`, « objectif réussi… ».
