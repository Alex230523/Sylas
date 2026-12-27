# Biens immobiliers : prêt, simulateur d'achat, patrimoine

- **Date** : 27 décembre 2026
- **Branche** : `claude/finances-biens-simulateur-pret`, partie de `main` à `7bfc1e5`
- **Demande d'Alex** : après la première étape (PR #295), « simulateur d'achat » d'abord, et le patrimoine net qui compte les biens (« valeur moins prêt »).
- **Décision** : [ADR 0069](../decisions/0069-pret-et-simulateur-d-achat.md).

## Ce qui change

- **Simulateur d'achat** sur la fiche d'un bien dont Alex est (ou serait) propriétaire : prix, frais, apport, taux, durée, loyer, charges. La mensualité, les intérêts, ce qui reste par mois et les rendements se recalculent à chaque frappe, sans rien écrire. Un bouton garde les chiffres : le prêt et, pour un projet, le prix, les frais et le loyer attendu.
- **Prêt** : panneau « Prêt » de la fiche (capital, taux, durée, première mensualité) ; mensualité, mensualités échues, capital restant dû, intérêts sur toute la durée ; ajouter, modifier, retirer.
- **Chiffres d'un bien avec prêt** : deux cartes de plus, « Mensualité » et « Reste par mois » (ou « À remettre par mois »), avec le rendement sur l'apport.
- **Projets à l'étude** : tableau de comparaison sur la liste (prix et frais, apport, mensualité, loyer, reste par mois, rendement net).
- **Patrimoine net** (page Finances) : avec un bien possédé, le chiffre en tête compte l'immobilier (valeur moins capital restant dû, à la part d'Alex) ; la ligne « Comptes » et la courbe ne changent pas.

## Comment c'est fait

- Migration `202612271004_finances_biens_prets` : table `property_loans`.
- `src/domains/finances/property-loan.ts` (pur) : taux du mois par la racine douzième, mensualité, mensualités échues, capital restant dû, année avec prêt, simulation, valeur nette.
- `properties.ts` : prêts, `propertyBook` avec prêts, `realEstateWorth`. Trois actions `finances.property_loan.*`. L'événement `finance.property_changed` gagne la partie « loan ».
- `src/components/finances/purchase-simulator.tsx` : composant client, calcule avec les mêmes fonctions pures que le serveur.

## Tests

- Unitaire : 8 de plus dans `tests/unit/biens-immobiliers.test.ts` (taux du mois vérifié sur une grille de banque, mensualité, mensualités échues, capital restant dû, résumé, année avec prêt, simulation, valeur nette).
- Intégration : 2 de plus (prêt, année, patrimoine, refus sur un bien loué, actions).
- Bout en bout : un parcours de plus dans `finances-biens` (simulateur sans écriture, chiffres gardés, comparaison des projets, accessibilité).

## Autre correctif dans cette branche

- `tests/e2e/atlas-import.spec.ts` : un import en double (fusion de #284 et #288) empêchait `main` de compiler. Même correctif que la PR #296, repris ici pour que les contrôles passent.

## Limites

- Estimation : mensualité constante à taux fixe, sans assurance ni frais de dossier ; pas de taux variable ; l'offre de la banque fait foi.
- Frais d'achat non calculés (ils dépendent de la région).
- Prêt aussi présent dans Actual : compté deux fois dans le patrimoine, l'écran le rappelle.
- La courbe du patrimoine ne compte pas l'immobilier.
- Vu seulement avec des données fictives.

## Reste à faire (même demande)

1. Problèmes et travaux : tâche, coût et qui paie, artisan et échanges, photos et documents.
2. Montants réels d'Actual et rappel « loyer non reçu ».
3. Rappels de fin de bail, de préavis et d'échéances du bien.
4. Fiscalité et règles par région.
