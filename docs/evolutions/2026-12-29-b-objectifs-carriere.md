# Objectifs › Carrière

- **Date** : 29 décembre 2026
- **Branche** : `claude/objectifs-carriere`, partie de `main` après la fusion de la PR #314.
- **Demande d'Alex** : « objectif carrière avec un cadre par projet (2 par 2) » ; cadres : ses projets de SYLAS et son emploi.
- **Décision** : [ADR 0076](../decisions/0076-objectifs-de-carriere.md).

## Ce qui change

- **Onglet « Carrière »** dans Objectifs, entre Sport et Hall of Fame.
- **Cadres deux par deux** : « Mon emploi » toujours ; un cadre par projet dès son premier objectif, avec le rappel de ses tâches et un lien vers le projet ; « Un autre projet » pour ouvrir un nouveau cadre.
- **Un objectif** : titre, échéance, cible chiffrée et unité facultatives ; « où j'en suis » tenu à la main ; Atteint, Abandonner, Rouvrir, Retirer.
- **Aperçu** : un bloc « Carrière », et ces objectifs dans le résumé et « À surveiller ».

## Reste (une pull request chacune)

1. **Finance** : épargne visée, apport pour un achat, patrimoine net cible, budget à tenir.
2. **Pilotage** : en avance et en retard sur tout, bilan régulier, prochaine action.

## Vérifié

- Voir la pull request pour les chiffres. Données fictives uniquement ; rien n'a été essayé sur la base d'Alex.

## À faire par Alex

- Une migration au déploiement : `202612291841_objectifs_carriere.sql` (une table nouvelle, rien de modifié).
