# Biens immobiliers : montants réels et loyer qui ne se voit pas

- **Date** : 27 décembre 2026
- **Branche** : `claude/finances-biens-montants-reels`, partie de `main` à `6ac1574`
- **Demande d'Alex** : montants venus d'Actual et d'une saisie à la main ; rappel « loyer non reçu ».
- **Décision** : [ADR 0071](../decisions/0071-montants-reels-d-un-bien.md).

## Ce qui change

- **Panneau « Encaissé et payé »** sur la fiche d'un bien : reçu, payé et net réel de l'année, net de l'année précédente, et la liste des mouvements avec leur source.
- **Trois façons de compter un montant** :
  - rattacher une transaction d'Actual (liste des quatre derniers mois, ou depuis « Liens ») ;
  - une **règle** : toutes les transactions dont le libellé contient un texte, passées et à venir ; rien n'est écrit dans Actual, la retirer défait tout ;
  - une **saisie à la main** (date, montant, reçu ou payé, libellé).
- La transaction reliée à un **problème** du bien compte aussi pour le bien.
- **Loyer qui ne se voit pas** : une alerte sur la fiche et une ligne sous le bien dans la liste, pour le mois en cours et les deux précédents, cinq jours après le jour de paiement. Seulement pour un bien suivi (une règle, ou une entrée déjà vue).

## Comment c'est fait

- Migration `202612271237_finances_biens_mouvements` : `property_movements` (saisies) et `property_tx_rules` (règles). Aucun accord au rôle des proches.
- `src/domains/finances/property-ledger-format.ts` (pur : totaux, loyers manquants) et `property-ledger.ts` (lecture des quatre sources, saisies, règles, transactions à proposer).
- Quatre actions `finances.property_movement.*` et `finances.property_rule.*` ; l'événement `finance.property_changed` gagne les parties « movement » et « rule ».
- Rattacher une transaction passe par le lien universel existant (`items.link`).

## Tests

- Unitaire : 5 de plus (totaux d'une période, mois décalé, loyer manquant, délai de grâce et bornes du bail, plusieurs baux).
- Intégration : 2 de plus (quatre sources comptées une fois, règle sans accents, loyer manquant puis saisi, transactions proposées, retraits, actions).
- Bout en bout : un parcours de plus dans `finances-biens` (saisie, alerte des loyers, règle, liste des biens, retraits ; accessibilité).

## Limites

- Ce n'est pas un constat d'impayé : le loyer peut être arrivé sur un compte que SYLAS ne lit pas.
- Les entrées comptent pour tout le bien, pas bail par bail.
- Une règle trop large compte des transactions sans rapport ; la liste montre chacune.
- Aucun rappel sur Aujourd'hui ni tâche pour l'instant : l'alerte est sur les écrans des biens.
- Essayé avec des transactions fictives ; aucune transaction réelle d'Actual n'a été rattachée.

## Reste à faire (même demande)

1. Rappels sur Aujourd'hui : loyer qui ne se voit pas, fin de bail et préavis, échéances du bien.
2. Fiscalité et règles par région (indexation du loyer, enregistrement, revenu cadastral, précompte).
