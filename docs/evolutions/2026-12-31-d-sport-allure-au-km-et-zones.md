# Sport : l'allure kilomètre par kilomètre et les zones cardiaques

- **Date** : 31 décembre 2026
- **Branche** : `claude/sport-allure-zones`, partie de `main` à `423ad299`, rebasée sur `72a0620e`
- **Demande d'Alex** : « oui » (31/12) à « SYLAS garde-t-il plus de données à l'import pour avoir l'allure au kilomètre et les zones cardiaques ? ». Suite du lot Course de la refonte des écrans Sport.

## Ce qui change

- **À l'import d'une séance, SYLAS calcule et garde son détail** : le temps, le cardio moyen et le dénivelé de chaque kilomètre, et le temps passé à chaque fréquence cardiaque. Trois chemins : un fichier déposé (GPX, TCX, FIT), la route et les mesures de cardio d'Apple Santé, l'archive Strava.
- **Fiche d'une séance** : un tableau « Allure au kilomètre » (le plus rapide et le plus lent marqués, quand ils diffèrent) et « Zones cardiaques » (cinq zones à 60, 70, 80 et 90 % de la fréquence maximale observée sur douze mois).
- **Les sorties déjà importées** n'ont pas ce détail. Elles le reçoivent quand le fichier est redéposé (« déjà importée, rien de doublé »), quand l'archive Strava est rejouée, ou quand Apple Santé renvoie la séance avec sa route. Rien n'est doublé.
- Les fichiers lisent maintenant le cardio de chaque point : champ `heart_rate` du FIT, `HeartRateBpm` du TCX, extension `hr` du GPX.

## Limites

- Une séance sans heures (trace dessinée à la main) n'a pas d'allure au kilomètre ; sans cardio, pas de zones.
- Les arrêts de plus de 30 secondes ne comptent pas dans l'allure d'un kilomètre : elle peut donc différer un peu de l'allure globale de la séance.
- Les zones sont une estimation : la référence est la fréquence la plus haute mesurée sur une séance des douze derniers mois, et le temps est gardé par tranches de 5 battements. Ce n'est pas une mesure médicale, l'écran le dit.
- Apple Santé n'envoie le cardio de la séance (`heartRateData`) et la route que si Health Auto Export est réglé pour : à vérifier sur un vrai envoi.

## Sécurité

- Le détail est **chiffré** (`encryptField`, contexte propre à la séance) : la fréquence cardiaque est une donnée de santé (ADR 0024). **Aucune position** n'y est gardée.
- Rien ne sort de SYLAS. Le conseil par IA ne reçoit pas ce détail.

## Comment c'est fait

- Migration `202612311401_sport_detail_seances` : table `workout_details` (détail chiffré, nombre de kilomètres, présence du cardio, source).
- Pur : `src/domains/sport/splits.ts` (`buildDetail`, `zoneTimes`, `splitExtremes`). Base : `workout-detail.ts` (`saveDetail`, `readDetail`, `observedMaxHr`). Écrit dans la transaction de chaque import, qui émet déjà son événement.
- Un détail déjà là n'est remplacé que s'il gagne le cardio ou les kilomètres qui lui manquaient ; ce qu'il avait reste.
- Interface : `src/components/sport/workout-sheet.tsx`.

## Tests

- Unitaires : `tests/unit/sport-allure-zones.test.ts` (10).
- Intégration : `tests/integration/sport-detail-seances.integration.ts` (7).
- Bout en bout : `tests/e2e/lot-05.spec.ts`, parcours « importer des courses » (fiche avec allure et zones).
