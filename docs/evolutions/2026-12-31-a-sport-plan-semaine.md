# Sport : le plan de la semaine, jour par jour, et « décaler »

- **Date** : 31 décembre 2026
- **Branche** : `claude/sport-plan`, partie de `main` à `48ecb1e4`
- **Demande d'Alex** : dans Plan, voir la semaine ; deux couleurs moitié-moitié le jour où il y a deux activités ; une fenêtre avec le rendez-vous de l'agenda quand on clique une séance ; des conseils d'après ce qui a été fait ; un repos « intelligent » qui décale plutôt qu'il n'allège, d'un clic. Quatrième lot de la refonte des écrans Sport (maquette du 30/12).

## Ce qui change

- **La page Plan s'ouvre sur la semaine** : quatre chiffres (au programme, faites, temps prévu, jours de repos) et sept jours avec leurs séances — faites, à confirmer, prévues, manquées. `?semaine=AAAA-MM-JJ` montre une autre semaine. Les réglages du plan (rotation, jours, bibliothèque, compétences) suivent, inchangés.
- **Deux activités le même jour** : le jour porte les deux couleurs, moitié-moitié. La couleur double toujours un texte.
- **Fenêtre d'une séance prévue** (`/sport/plan/seance/<id>`) : le rendez-vous (jour, heure, calendrier, lieu), la durée, ce qui est au programme (exercices de la séance type ou blocs de la sortie), les autres séances du jour, la dernière fois. Depuis le plan elle s'ouvre en fenêtre ; l'adresse ouverte directement donne la même fiche en page. Une séance faite ouvre sa fiche (lot 3).
- **Décaler** : un bouton par jour libre des sept prochains jours. La séance et son rendez-vous passent à ce jour, à la même heure et pour la même durée ; le reste de sa série ne bouge pas. Rien ne bouge sans ce clic.
- **Conseils, d'après ce que tu as fait** : une séance prévue manquée (à reprendre un jour libre), forme du jour basse avec une séance dure aujourd'hui, deux courses dures deux jours de suite, quatre jours de suite sans repos. Chacun propose de décaler, quand un jour libre existe. Trois conseils au plus.

## Limites

- Les conseils sont des règles écrites, calculées dans SYLAS, sans IA. L'analyse rédigée par Claude est le lot 5.
- La fenêtre ne montre ni temps de trajet ni rappel : SYLAS ne les connaît pas.
- Le jour à deux couleurs est dans Plan ; la vue d'ensemble de Sport n'a pas de calendrier de jours.
- Pour une date au-delà des jours proposés, on déplace le rendez-vous dans l'agenda (la séance suit, comme avant).

## Comment c'est fait

- Aucune migration.
- Pur : `src/domains/sport/week-plan.ts` (`buildWeek`, `weekAdvice`, `adviceText`, `dayColors`). Lecture : `week-plan-store.ts` (`loadWeekPlan`, `loadPlannedSheet`).
- Écriture : `shiftPlannedSession` (`planning.ts`), action `sport.session.shift` (un agent la propose, Alex valide), route `POST /api/sport/prevues/:id/decaler`. Journal d'audit `sport.session_moved` (le nombre de jours, rien d'autre) ; événement `sport.plan_changed` avec le verbe `moved`, dans la même transaction.
- Interface : `src/components/sport/week-plan.tsx`, `planned-sheet.tsx`, `plan-shift.tsx` ; page `sport/plan/seance/[id]` et route interceptée `@modal/(.)sport/plan/seance/[id]`.

## Tests

- Unitaires : `tests/unit/sport-plan-semaine.test.ts` (9).
- Intégration : `tests/integration/sport-plan-semaine.integration.ts` (7).
- Bout en bout : `tests/e2e/lot-05.spec.ts`, parcours « plan : la semaine jour par jour… ».
