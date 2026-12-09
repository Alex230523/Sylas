# 2026-12-09 — I — Finances : historique du budget sur douze mois

Module : [Finances](../cahier-des-charges/finances.md).

## Périmètre

SYLAS ne montrait que le budget du mois en cours (dépassements, revue du mois). Alex voit maintenant comment chaque catégorie de dépense a évolué sur l'année.

## Ce qui a changé

- **Lecture d'Actual** (`pullBudget`, `sync.ts`) : le mois en cours et le précédent sont relus à chaque passage, comme avant. Les mois plus anciens ne sont plus relus : chacun garde la photo prise quand il était le mois précédent, donc sa fin. Les mois qui manquent parmi les douze derniers (budget suivi depuis peu) sont lus une fois. Aucune migration : `finance_budget_months` gardait déjà les mois passés.
- **Cœur** : `budgetHistory` (`overview.ts`) lit les douze derniers mois des budgets perso ; `buildBudgetHistory` (`format.ts`, pur) en fait le tableau (dépenses en positif, dépassement comme Actual : reste négatif, report compris).
- **Interface** : bloc « Douze derniers mois » sur la page Finances, un tableau catégorie × mois « dépensé / prévu », cases dépassées surlignées et annoncées aux lecteurs d'écran, ligne de total. Un tableau plutôt qu'un graphique : on y cherche une catégorie et un mois précis.

## Tests

- Unitaires (`finances.test.ts`) : construction du tableau (cases vides, hors période, catégorie sans rien, remboursement), libellés courts, arrondi à l'euro.
- Intégration (`finances.integration.ts`) : douze mois lus au premier passage (pas le treizième), puis photo d'un mois passé gardée même si Actual change.
- Bout en bout (`lot-04.spec.ts`) : la ligne « Courses » montre le mois d'il y a deux mois et le dépassement du mois, et la page passe axe.
