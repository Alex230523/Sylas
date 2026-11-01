# Sport

| Lot | Difficulté | Urgence | État    | Identifiant |
| --- | ---------- | ------- | ------- | ----------- |
| 5   | 3/5        | 3/5     | À venir | `sport`     |

Le journal de toutes les séances, la rotation des quatre séances et les objectifs.

## Fonctionnalités

- Journal de toutes les séances.
- Plan : rotation des 4 séances, skills calisthenics.
- Objectifs (courses, volume, records), statistiques, médailles.

## Données et connecteurs

Apple Santé via Health Auto Export (Apple Watch ou toute montre qui écrit dans Apple Santé), Strava (affichage de ses propres données), Basic-Fit (Raccourci iOS à l'arrivée).

## Automatisations

| Automatisation            | Déclencheur → résultat                                                                                    | Lot |
| ------------------------- | --------------------------------------------------------------------------------------------------------- | --- |
| Séance enregistrée seule  | Activité Strava ou Santé, ou arrivée à la Basic-Fit → séance notée, rotation avancée, objectif mis à jour | 5   |
| Séance adaptée à la forme | Mauvaise nuit ou fatigue relevées par la montre → séance du jour allégée proposée                         | 5   |
| Entretien du vélo         | Kilomètres du vélo sur Strava → rappel de révision et de changement de pièces                             | 5   |

## Éléments

Types inscrits dans la table `items` (catalogue `src/lib/items/kinds.ts`) : `workout` (Séance).

## Liens avec les autres modules

Hall of Fame (trophées), Santé, Agenda, Cockpit.

## Points ouverts

- Conditions de l'API Strava (depuis novembre 2024) : pas d'entraînement d'IA, analytique encadrée ; privilégier Apple Santé.

## Contrat du module (à compléter au début de son lot)

Tables, événements émis et écoutés, écrans, connecteurs, tests et critères de recette — voir [src/domains/README.md](../../src/domains/README.md).
