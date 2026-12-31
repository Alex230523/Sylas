# 31 décembre 2026 (b) — Allure au km ou temps total : le choix vaut partout dans la course

Demande d'Alex (29/12) : « juste pouvoir changer le temps en par km (sur tout) et pas que en distance totale ». Le choix « Allure /km » ou « Temps total » de Sport › Course ne valait que pour les objectifs de course (#326).

## Ce qui change

Le même choix règle maintenant :

- **Meilleurs temps par distance** : « 5:12 /km (52 min 00 s) » ou l'inverse.
- **Prévisions par distance** : la première colonne, en gras, est l'allure prévue ou le temps prévu ; l'autre suit. La phrase sur la sortie de référence aussi.
- **Sport › Progrès** : le temps visé et le temps officiel d'une course.
- **Conseil par IA** : les faits envoyés disent comment Alex lit un temps (`timeReading`), et une règle du prompt demande de l'écrire ainsi. Prompt `conseil-sport-v2`.

## Pas changé

- La fiche et la liste des sorties montraient déjà l'allure et la durée côte à côte.
- Records (distance, durée, allure, dénivelé) : chacun est une mesure à part, pas un temps sur une distance.
- Le trophée du Hall of Fame garde le temps officiel : c'est le résultat tel qu'il a été donné.

## Technique

`raceTimeText` (`src/domains/sport/progress.ts`, pur), pages `sport/course` et `sport/progres`, `src/ai/prompts/sport-advice.ts`, `src/domains/sport/ai-advice.ts`. Ni migration ni dépendance.

## Vérifié

- Unitaires : `tests/unit/objectif-course.test.ts`.
- Intégration : `tests/integration/conseil-sport-ia.integration.ts` (le fait `timeReading` suit le réglage).
- Bout en bout : `tests/e2e/lot-05.spec.ts` (meilleurs temps, prévisions dans les deux lectures).
- Le respect de la règle par le vrai Claude n'est pas vérifié : les tests utilisent un faux serveur.
