# 0077 — Objectifs › Finance : épargne, apport, patrimoine net, budget

- **Date** : 2026-12-29
- **Statut** : Acceptée (réponses d'Alex du 29 décembre 2026 : « épargne visée, apport pour un achat, patrimoine net cible, budget à tenir »)
- **Lot** : hors lot, suite des ADR [0074](0074-objectifs-reunis.md) à [0076](0076-objectifs-de-carriere.md)

## Contexte

Finances sait lire les comptes, le budget du mois (Actual) et le patrimoine net, biens immobiliers compris ([ADR 0069](0069-pret-et-simulateur-d-achat.md)). Rien ne disait ce qu'Alex vise.

## Décision

- **Un objectif de finance est un élément `finance_goal`** avec une ligne `finance_goals`, d'une des quatre sortes. La sorte ne change pas après coup.
- **Où il en est se lit, rien n'est recopié** :
  - **Épargne visée** et **apport pour un achat** : la somme des soldes des comptes rattachés (`finance_goal_accounts`). Sans compte rattaché, un montant tenu à la main. L'apport peut se rattacher à un bien « à l'étude » des Biens immobiliers.
  - **Patrimoine net cible** : comme sur la page Finances, les comptes des budgets personnels plus l'immobilier (valeur moins capital restant dû). Sans budget lu ni bien possédé, l'écran dit « pas encore de comptes lus » : pas de zéro inventé.
  - **Budget à tenir** : les dépenses du mois en cours des budgets personnels (catégories de dépense, remboursements déduits), face au plafond fixé ; sans plafond, face à ce qui est budgété dans Actual. Sans mois lu, « pas de budget lu ce mois-ci ».
- **Le point de départ** : le jour où l'objectif est fixé, SYLAS garde le montant du moment (`baseline_cents`). L'avancement est la part du chemin entre ce départ et la cible, et le rythme (en avance, en retard) se compare au temps écoulé jusqu'à l'échéance. L'écran montre toujours le montant réel « X sur Y ».
- **Le budget a son propre vocabulaire** : « Dans le budget », « Trop vite » (la part dépensée dépasse de plus de 5 points la part du mois écoulée), « Dépassé ». Il n'est jamais « en avance » ni « atteint » : il recommence chaque mois.
- **Dans l'aperçu** : chaque objectif est une carte « Finance ».
- **Écritures par des actions** `objectives.finance.create`, `.update`, `.remove`, sur validation pour une IA. **Événement** `objective.finance_changed` : l'action et la sorte, jamais un montant, un titre ni un nom de compte.

## Conséquences

- Les montants ne valent que ce que vaut la dernière lecture d'Actual ; l'objectif ne déclenche aucune lecture.
- Changer les comptes rattachés ne recalcule pas le point de départ.
- Un compte supprimé dans Actual se détache seul ; sans compte restant, l'objectif retombe sur le montant tenu à la main.
- Pas de rappel ni de notification : l'aperçu et « À surveiller » suffisent pour l'instant.
- Les tables ne sont pas accordées au rôle des proches.

## Alternatives écartées

- **Recopier un solde chaque jour pour tracer une courbe** : un instantané de plus à tenir juste ; le patrimoine a déjà sa courbe sur la page Finances.
- **Un plafond par catégorie** : c'est le rôle du budget dans Actual ; ici, un seul plafond pour le mois.
- **Mesurer l'épargne par les virements** : il faudrait deviner lesquels comptent.
