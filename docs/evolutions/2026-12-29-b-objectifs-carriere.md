# Objectifs › Carrière et Finance

- **Date** : 29 décembre 2026
- **Branche** : `claude/objectifs-carriere`, partie de `main` après la fusion de la PR #314.
- **Demande d'Alex** : « objectif carrière avec un cadre par projet (2 par 2) » ; cadres : ses projets de SYLAS et son emploi.
- **Décision** : [ADR 0076](../decisions/0076-objectifs-de-carriere.md).

## Ce qui change

- **Onglet « Carrière »** dans Objectifs, entre Sport et Hall of Fame.
- **Cadres deux par deux** : « Mon emploi » toujours ; un cadre par projet dès son premier objectif, avec le rappel de ses tâches et un lien vers le projet ; « Un autre projet » pour ouvrir un nouveau cadre.
- **Un objectif** : titre, échéance, cible chiffrée et unité facultatives ; « où j'en suis » tenu à la main ; Atteint, Abandonner, Rouvrir, Retirer.
- **Aperçu** : un bloc « Carrière », et ces objectifs dans le résumé et « À surveiller ».

## Finance ([ADR 0077](../decisions/0077-objectifs-de-finance.md)), même branche

- **Onglet « Finance »**, entre Carrière et Hall of Fame.
- **Quatre sortes** : épargne visée et apport pour un achat (soldes des comptes cochés, sinon montant tenu à la main ; l'apport se rattache à un bien à l'étude), patrimoine net cible (comptes personnels plus immobilier), budget à tenir (dépenses du mois lues dans Actual, face au plafond).
- **Rien d'inventé** : sans compte lu ou sans budget du mois, l'écran le dit au lieu d'afficher zéro.
- **Aperçu** : un bloc « Finance ».

## Reste

1. **Pilotage** : en avance et en retard sur tout, bilan régulier, prochaine action.

## Vérifié

- Voir la pull request pour les chiffres. Données fictives uniquement ; rien n'a été essayé sur la base d'Alex.

## À faire par Alex

- Deux migrations au déploiement : `202612291841_objectifs_carriere.sql` et `202612291912_objectifs_finance.sql` (tables nouvelles, rien de modifié).
