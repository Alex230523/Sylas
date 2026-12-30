# Sport : les passages à la salle et la confirmation en un geste

- **Date** : 30 décembre 2026
- **Branche** : `claude/sport-pointages`, partie de `main` à `5c07a532`
- **Demande d'Alex** : rendre la confirmation d'une séance de salle plus simple, et estimer le temps passé à la salle d'après les ouvertures de l'application Basic-Fit, que son automatisation iPhone signale déjà à SYLAS. Premier lot de la refonte des écrans Sport (maquette du 30/12).

## Ce qui change

- **Passages** : le premier appel de l'automatisation ouvre la séance, comme avant. Chaque appel suivant de la même visite est gardé comme passage. Deux appels à moins de 2 minutes n'en font qu'un.
- **Durée estimée** : à partir de deux passages, le temps entre le premier et le dernier, plus un demi-intervalle moyen (on reste encore un peu après le dernier passage), arrondi à 5 minutes. La marge affichée est ce demi-intervalle.
- **Même visite** : tant qu'un passage a moins de 3 heures. Une longue séance pointée régulièrement reste une seule séance.
- **Confirmation** : une question (« Salle Exemple, hier à 18 h 12 — séance B1, environ 1 h 35 ? »), deux boutons (« Oui, faite », « Pas de séance »). « Oui, faite » prend la durée estimée. « Corriger la durée » ouvre le champ. « Tout confirmer » quand plusieurs séances attendent.
- **Raccourci** : sa réponse dit où en est le compteur (« Passage 3 : environ 1 h 20 sur place. »).
- La montre garde le dernier mot : si Apple Santé envoie la séance, ses mesures remplacent l'estimation, comme avant.

## Comment c'est fait

- Migration `202612301303_sport_pointages` : `workout_checkins` (une heure par ligne).
- `src/domains/sport/checkins.ts` (pur) ; `recordArrival` et `visitEstimates` dans `workouts.ts`. Événement `sport.checkin_noted`, sans heure ni lieu.
- `PendingWorkoutActions` refait, `ConfirmAllPending` ajouté ; pages Sport, séance et Aujourd'hui.

## Tests

- Unitaire : `tests/unit/sport-pointages.test.ts` (7).
- Intégration : `tests/integration/sport-pointages.integration.ts` (9).
- Bout en bout : le parcours de l'arrivée dans `tests/e2e/lot-05.spec.ts` suit la nouvelle confirmation.

## Limites

- Avec un seul passage, il n'y a pas de durée : il faut ouvrir l'application au moins une deuxième fois.
- La confirmation groupée ne concerne que les arrivées à la salle ; une course prévue passée se confirme toujours depuis sa ligne.
