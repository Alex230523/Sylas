# Sport : comparer deux séances kilomètre par kilomètre

- **Date** : 31 décembre 2026
- **Branche** : `claude/sport-comparer-km`, partie de `main` à `ca1d9ef8`
- **Demande d'Alex** : suite de « comparer deux sorties » (#363), possible depuis que le détail d'une séance est gardé à l'import (#361).

## Ce qui change

- **Page « Comparer deux séances »** : un tableau « Kilomètre par kilomètre » — l'allure et le cardio de chaque kilomètre des deux séances, l'écart, et une phrase (« plus rapide sur 4, plus lente sur 1, sur 6 kilomètres comparés »).
- La comparaison porte sur les kilomètres entiers que les deux séances ont en commun, dans l'ordre ; la plus longue continue au-delà.
- Sans détail d'un côté (séance importée avant #361, ou sans heures), la page le dit et explique comment l'obtenir.

## Correction au passage (détail d'une séance, #361)

Un trou de plus de 30 secondes entre deux points était toujours compté comme une pause. Une montre qui n'enregistre qu'un point par minute perdait donc tout son temps, et ses kilomètres n'avaient pas d'allure. Désormais un long trou n'est une pause que si l'on n'a presque pas avancé (moins de 0,5 m/s). Un détail déjà gardé avec l'ancienne règle n'est pas recalculé.

## Limites

- Les kilomètres comparés ne sont pas forcément les mêmes endroits : deux parcours différents se comparent au rythme, pas au terrain. La page le dit.

## Comment c'est fait

- Aucune migration, aucune écriture. `compareSplits`, `splitSentence` et `loadCompare` (qui lit maintenant les deux détails) dans `src/domains/sport/compare.ts` ; `buildDetail` dans `splits.ts` ; page `sport/comparer`.

## Tests

- Unitaires : `tests/unit/sport-comparer.test.ts` (3 cas de plus), `tests/unit/sport-allure-zones.test.ts` (1 cas de plus).
- Intégration : `tests/integration/sport-course-fiche.integration.ts` (1 cas de plus).
- Bout en bout : `tests/e2e/lot-05.spec.ts`, parcours « course : sous-onglets… ».
