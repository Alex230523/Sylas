# 2026-12-09 — M — Graphiques dans les modules : tâches faites, budget du Homestead

Demande d'Alex : « mets des graphiques là où tu peux ». Ce qui existait déjà ou arrive par d'autres évolutions : patrimoine net (Finances), temps d'entraînement par semaine (Sport › Progrès), humeur sur 30 jours (Journal), mesures d'Apple Santé ([D](2026-12-09-d-graphiques-des-mesures.md)), prises de sang, minutes de sport et mesures sur le tableau de bord de la Santé ([J](2026-12-09-j-sante-en-trois-espaces.md)), historique du budget ([I](2026-12-09-i-finances-historique-du-budget.md)).

## Ce qui a changé

- **Tâches › Faites** : les tâches faites par semaine sur 8 semaines (`completedPerWeek`, semaine locale de Bruxelles), en barres, avec les valeurs en tableau.
- **Homestead › Zones et systèmes** : une barre d'avancement du budget (dépensé sur prévu) par zone, avec le pourcentage écrit ; un dépassement passe en orange.

Écartés, faute de données qui fassent une courbe utile : l'agenda (déjà une grille), les contacts, les documents, l'inventaire (des listes plus que des séries).

## Tests

- Intégration (`tasks.integration.ts`) : tâches faites par semaine locale, semaines vides comprises, une tâche faite à 0 h 30 le lundi comptée dans sa semaine.
- Bout en bout : la vue « Faites » montre le graphique et passe axe (`socle.spec.ts`) ; la colonne d'avancement est là (`lot-07.spec.ts`).
