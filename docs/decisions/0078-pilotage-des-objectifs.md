# 0078 — Objectifs › Pilotage : rythme, prochaine action, bilan du mois

- **Date** : 2026-12-29
- **Statut** : Acceptée (réponses d'Alex du 29 décembre 2026 pour le pilotage : « en avance, en retard », « bilan régulier », « prochaine action »)
- **Lot** : hors lot, suite des ADR [0074](0074-objectifs-reunis.md) à [0077](0077-objectifs-de-finance.md)

## Contexte

L'aperçu montre tous les objectifs. Il manquait de quoi les conduire : ce qui demande de l'attention, quoi faire ensuite pour chacun, et un moment régulier pour faire le point.

## Décision

- **Un onglet « Pilotage »**, juste après l'aperçu.
- **Où j'en suis** : tous les objectifs en cours, tous domaines confondus, rangés en quatre groupes : en retard (échéance passée comprise), dans les temps, en avance, sans mesure. Le rythme est celui de l'[ADR 0074](0074-objectifs-reunis.md) ; rien de nouveau n'est calculé.
- **La prochaine action d'un objectif est une tâche.** C'est la première tâche encore ouverte reliée à l'objectif par un lien universel, par échéance. La poser depuis le pilotage crée une tâche « Prépare » cet objectif, visible et gérable dans Tâches. Terminée ou annulée, la tâche suivante prend sa place ; sinon l'objectif redevient « sans prochaine action ». Aucune table.
- **Un bilan par mois** (`objective_reviews`) : ce qu'Alex retient, et la photo des objectifs le jour du bilan (en cours, en avance, dans les temps, en retard, échéance passée, atteints). Il se note pour le mois en cours, ou pour le mois précédent tant qu'on est dans le suivant. Le refaire remplace le texte et la photo.
- **Écritures par des actions** `objectives.next_action.add` et `objectives.review.save`, sur validation pour une IA. **Événements** `objective.next_action_set` (la sorte d'élément) et `objective.review_saved` (le mois) : aucun texte.

## Conséquences

- La photo d'un bilan est une copie voulue : elle dit où en étaient les objectifs ce jour-là, même s'ils changent ensuite.
- Pas de rappel « fais ton bilan » sur Aujourd'hui ni de notification : l'onglet dit « à faire ». À ajouter si l'usage le demande.
- Une tâche reliée à un objectif pour une autre raison (une tâche d'un apprentissage) compte aussi comme prochaine action : c'est le même lien.
- Un objectif de la zone Santé n'apparaît pas ici, comme dans l'aperçu.

## Alternatives écartées

- **Un champ texte « prochaine action » sur chaque objectif** : une action de plus à tenir à jour, qui ne se coche nulle part.
- **Un bilan par semaine** : trop fréquent pour des objectifs à l'année ; le mois peut se resserrer plus tard.
- **Recalculer le passé au lieu d'une photo** : les soldes et les séances d'hier ne se rejouent pas tous.
