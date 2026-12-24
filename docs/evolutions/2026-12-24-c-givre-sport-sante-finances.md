# 2026-12-24 — C — Style Givre, lot 5 : Sport, Santé et Finances

Suite du style « Givre » ([ADR 0057](../decisions/0057-style-givre.md)), d'après les maquettes validées par Alex.

## Ce qui change pour Alex

- **Sport** : la page s'ouvre sur « Sport, cette semaine », les deux lignes de pastilles (Salle, Course) et les
  deux chiffres déjà vus sur Aujourd'hui. Les tuiles de l'aperçu (volume, fréquence, distance…) sont en verre.
- **Santé** : les habitudes du jour sont en pastilles, comme sur Aujourd'hui ; une habitude mesurée garde sa ligne.
- **Finances** : les tuiles de chiffres sont en verre. Un ton ne colorie plus la tuile entière : un liseré en
  haut, et le chiffre garde sa couleur.
- **Partout** : un bandeau d'alerte (accès à la banque qui prend fin, Apple Santé pas encore branché…) est en
  verre, avec sa gravité dans un liseré à gauche, au lieu d'un fond jaune ou rouge plein.

## Pas dans ce lot

De la maquette, restent des fonctions à valider avant de les coder : le graphique « Volume des 12 dernières
semaines » en barres empilées et les records récents sur la page Sport ; les six tuiles à courbe (sommeil,
fréquence au repos, variabilité, Body Battery, poids, VO2 max) en tête de la page Santé ; les dépenses du mois
par catégorie en barres sur la page Finances.

## Technique

- `src/app/(owner)/sport/page.tsx` : `SportWeekSummary` avec `sportWeek(facts, today, state.trainingWeekdays)`,
  sans lecture de plus (les séances étaient déjà chargées).
- `src/app/(owner)/sante/page.tsx` : `HabitChecklist compact`.
- `src/app/globals.css` : tuiles, bandeaux.
- Aucune migration, aucune dépendance.

## Tests

- `tests/e2e/givre-sante-finances.spec.ts` (projet `givre-sante-finances`) : la semaine avant l'aperçu, ses sept
  colonnes et ses deux chiffres ; accessibilité et absence de débordement sur les trois pages, ordinateur et
  téléphone.
