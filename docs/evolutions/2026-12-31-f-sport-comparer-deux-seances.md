# Sport : comparer deux séances au choix

- **Date** : 31 décembre 2026
- **Branche** : `claude/sport-comparer`, partie de `main` à `72a0620e`, rebasée sur `19864e67`
- **Demande d'Alex** : idée retenue le 30/12 (« comparer deux sorties ») ; le lot Course ne comparait qu'avec la sortie précédente du même genre.

## Ce qui change

- **Page `/sport/comparer?a=…&b=…`** : les chiffres de deux séances côte à côte (distance, temps, allure, cardio moyen et maximal, dénivelé, énergie, ressenti) et l'écart de la première sur la seconde, avec une phrase de résumé. « Inverser » échange les deux.
- **Choisir la seconde** : les vingt dernières séances du même sport.
- **Depuis la fiche d'une séance** : le bouton « Comparer avec une autre séance ».

## Limites

- L'écart d'allure n'est dit qu'entre deux séances du même sport. Aucun jugement : le terrain, la météo et la forme comptent, la page le dit.
- Pas de comparaison kilomètre par kilomètre : elle s'appuiera sur le détail gardé à l'import (#361, fusionnée) ; lot suivant.
- Le choix se fait parmi les vingt dernières séances du même sport ; pour une plus ancienne, on part de sa fiche.

## Comment c'est fait

- Aucune migration, aucune écriture. `src/domains/sport/compare.ts` (`compareRows`, `compareSentence`, `loadCompare`), page `src/app/(owner)/sport/comparer/page.tsx`, un lien dans `workout-sheet.tsx`.

## Tests

- Unitaires : `tests/unit/sport-comparer.test.ts` (4).
- Intégration : `tests/integration/sport-course-fiche.integration.ts` (2 cas de plus).
- Bout en bout : `tests/e2e/lot-05.spec.ts`, parcours « course : sous-onglets… ».
