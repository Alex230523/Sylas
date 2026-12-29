# Objectifs › Pilotage

- **Date** : 29 décembre 2026
- **Demande d'Alex** : un onglet de pilotage relié aux données existantes ; réponses : « en avance, en retard », « bilan régulier », « prochaine action ».
- **Décision** : [ADR 0078](../decisions/0078-pilotage-des-objectifs.md).

## Ce qui change

- **Onglet « Pilotage »**, après l'aperçu.
- **Où j'en suis** : tous les objectifs en cours par groupe (en retard, dans les temps, en avance, sans mesure), avec leur domaine.
- **Prochaine action** : sous chaque objectif, sa première tâche ouverte reliée ; sinon un champ pour la poser, qui crée la tâche dans Tâches.
- **Bilan du mois** : un texte et la photo des objectifs du jour ; les bilans passés à côté ; le mois précédent se rattrape tant qu'on est dans le suivant.

## Ce qui n'est pas fait

- Pas de rappel du bilan sur Aujourd'hui ni de notification.
- Les cibles d'habitudes (Journal) ne sont toujours pas dans les objectifs.
- Modifier à l'écran un objectif de carrière ou de finance après création.

## Vérifié

- Voir la pull request pour les chiffres. Données fictives uniquement.

## À faire par Alex

- Une migration au déploiement : `202612291944_objectifs_bilans.sql` (une table nouvelle).
