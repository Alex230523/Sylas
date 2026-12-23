# 2026-12-23 — H — Style Givre, lot 3A : Agenda et Tâches

Troisième lot du style « Givre » ([ADR 0057](../decisions/0057-style-givre.md)), d'après les maquettes validées
par Alex (canevas « SYLAS — Aujourd'hui, avant et après », page « Autres pages »).

## Ce qui change pour Alex

- **Agenda** : la grille de la semaine est une carte en verre aux coins arrondis, avec des traits plus légers. Un
  rendez-vous est une petite carte claire ; sa couleur reste dans le liseré de gauche. La colonne du jour porte
  l'étiquette « Aujourd'hui ». Rien ne change dans les gestes (tracer, déplacer, étirer).
- **Tâches** : une colonne à droite de la liste, sur ordinateur.
  - « Par casquette » : combien de tâches ouvertes par casquette, en barres.
  - « En attente de » : les quatre premières attentes, avec la personne attendue.
  - « Revient dans les 7 jours » : les tâches répétées dont l'échéance arrive.
    Sur iPhone, ces trois blocs passent sous la liste.

## Pas dans ce lot

De la maquette, restent : les filtres par calendrier et le sélecteur Jour / 7 jours / Mois de l'Agenda (ce sont des
fonctions nouvelles, pas du style), puis Projets et Notes (lots 3B et 3C).

## Technique

- `src/lib/task-side.ts` : `taskSide(active, waiting, today)`, pur.
- `src/app/(owner)/taches/page.tsx` : deux lectures de plus (`contextes`, `en-attente`), aucune écriture.
- `src/app/globals.css` : `.week` et ses rendez-vous, `.tasks-layout`, `.context-bars`, `.side-rows`.
- Aucune migration, aucune dépendance.

## Tests

- `tests/unit/task-side.test.ts`.
- `tests/e2e/givre-pages.spec.ts` (projet `givre-pages`) : la colonne de droite et sa place, téléphone sans
  débordement, grille arrondie et étiquette du jour, accessibilité.
