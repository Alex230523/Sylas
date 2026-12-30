# Sport : l'onglet Course refait, et la fiche d'une sortie en fenêtre

- **Date** : 30 décembre 2026
- **Branche** : `claude/sport-course`, partie de `main` à `dfc1d1c9`
- **Demande d'Alex** : dans Course, des sous-onglets, les prévisions sur les différentes distances, les objectifs, plus de données, les cartes des sorties, et une fenêtre avec toutes les statistiques quand on clique sur une course. Troisième lot de la refonte des écrans Sport (maquette du 30/12).

## Ce qui change

- **Cinq vues dans Course**, par adresse (`/sport/course?vue=…`) : Vue d'ensemble, Sorties, Modèles de sortie, Prévisions, Objectifs. Les modèles et les objectifs, avant sur la même page, ont chacun leur vue.
- **Vue d'ensemble** : l'aperçu de la période, le conseil (s'il est activé), une ligne discrète sur la charge de la semaine (kilomètres depuis lundi face à la moyenne des quatre semaines d'avant), la carte « Tes parcours » (les 40 dernières sorties qui ont un tracé ; survol = la sortie, clic = sa fiche) et les meilleurs temps.
- **Prévisions** : temps prévu sur 5 km, 10 km, semi-marathon et marathon, avec l'allure et la fiabilité, à partir de la meilleure sortie des 120 derniers jours (formule de Riegel). La page dit d'où vient le calcul et sa limite.
- **Meilleurs temps** par distance : la sortie entière la plus rapide de cette longueur (entre 97 % et 110 % de la distance), reliée à sa fiche.
- **Fiche d'une séance** (`/sport/seances/<id>/fiche`) : tracé sur la carte hors ligne, chiffres en tuiles (distance, temps, allure, cardio, dénivelé, énergie, ressenti, matériel), profil d'altitude, comparaison avec la sortie précédente du même genre, et la note, qu'on écrit sur place. Depuis la liste d'une section (Salle, Course, Autres) elle s'ouvre en fenêtre par-dessus la liste ; l'adresse ouverte directement donne la même fiche en page. « Corriger ou relier la séance » mène à la page complète, inchangée.
- La note reste dans SYLAS : rien n'est envoyé à Strava.

## Ce que la fiche ne montre pas, et pourquoi

- **Pas d'allure kilomètre par kilomètre, pas de zones cardiaques.** Une trace gardée n'a que des positions et des altitudes (pas d'heures), et une séance n'a que sa fréquence moyenne et maximale. Les montrer demanderait de garder plus de données à l'import : un lot à part, à décider.
- **Les prévisions partent de sorties entières**, souvent courues en dessous du maximum : elles sont prudentes.

## Comment c'est fait

- Aucune migration, aucune écriture nouvelle : la note passe par l'action `sport.workout.update` existante.
- Pur : `src/domains/sport/run-forecast.ts` (meilleurs temps, prévisions, charge de la semaine). Lecture : `workout-sheet.ts` (fiche, comparaison, profil), `run-routes.ts` (tracés allégés à 200 points ; une trace illisible est passée).
- Interface : `src/components/sport/workout-sheet.tsx`, `workout-sheet-parts.tsx` ; page `sport/seances/[id]/fiche` et route interceptée `@modal/(.)sport/seances/[id]/fiche` ; `TrekMap` reçoit `fitAll`, `label`, `fallback`, `compact` ; `SportSectionView` reçoit `tabs`, `showOverview`, `showWorkouts`.
- La carte ne s'affiche que si le fond de carte est posé sur le NAS, comme pour les treks ; aucune requête ne part sur Internet.

## Tests

- Unitaires : `tests/unit/sport-course-previsions.test.ts` (9).
- Intégration : `tests/integration/sport-course-fiche.integration.ts` (7).
- Bout en bout : `tests/e2e/lot-05.spec.ts` — nouveau parcours « course : sous-onglets… », et les parcours des modèles et des objectifs suivent leurs nouvelles adresses.

## Reste à faire (lots suivants de la refonte)

- Plan (lot 4), analyse par Claude et bilan du mois (lot 5), Salle et Treks (lot 6).
- Comparer deux sorties au choix (aujourd'hui : seulement avec la précédente du même genre).
- La note prise en compte par l'analyse : avec le lot 5.
