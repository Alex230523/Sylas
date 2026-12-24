# 2026-12-24 — E — Sport : volume des douze semaines et records récents

Première des fonctions nouvelles des maquettes, validées par Alex le 24 décembre (page « À valider » du canevas,
planche Sport, numéros 1 et 2), avec sa demande : **les chiffres dans les barres**.

## Ce qui change pour Alex

- **Volume des 12 dernières semaines**, sur la page Sport : une colonne par semaine, les kilomètres de course
  (orange) posés sur les séances de salle (violet). Chaque barre porte son chiffre ; la semaine en cours est plus
  soutenue et cernée. « Voir les valeurs » donne le même contenu en tableau.
- **Records récents**, à côté : les trois derniers records en date, avec un lien vers la séance. La liste complète
  reste dans Sport › Progrès.

## Choix

- Course et salle n'ont pas la même unité : chacune a sa propre échelle (la plus haute barre de course, la plus
  haute barre de salle). C'est le chiffre dans la barre qui se lit, pas une graduation commune.
- Une barre trop basse pour son chiffre l'affiche juste au-dessus.
- Le graphique « Temps d'entraînement » de Sport › Progrès ne change pas.

## Technique

- `src/domains/sport/progress.ts` : `weeklyRunGym(facts, today, weeks)` et `recentRecords(facts, limit)`, purs.
- `src/components/sport/run-gym-chart.tsx` : composant serveur, sans script.
- `src/app/(owner)/sport/page.tsx` : une lecture de plus (`workoutFacts` sur tout l'historique, comme Progrès).
- `src/app/globals.css` : `.run-gym*`, `.record-list`.
- Aucune migration, aucune dépendance.

## Tests

- `tests/unit/sport-run-gym.test.ts`.
- `tests/e2e/sport-volume.spec.ts` (projet `sport-volume`) : douze semaines, chiffre dans la barre et à
  l'intérieur de ses bords, tableau des valeurs, records, accessibilité en clair, en sombre et sur téléphone.
