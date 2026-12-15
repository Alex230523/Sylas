# 0044 — Budget en euros, plafond strict, réservation avant chaque appel à l'IA

- **Date** : 2026-12-15
- **Statut** : Acceptée
- **Lot** : 13
- **Remplace en partie** : [0017](0017-ia-claude.md) (le plafond mensuel en dollars ; la passerelle unique, le masquage et le journal tiennent toujours)

## Contexte

Le Masterplan 2.0 (§6) fixe un plafond strict de 10 € par mois pour tout ce que SYLAS coûte, IA comprise, et demande une réservation transactionnelle avant les appels à l'IA. Jusqu'ici, le plafond était de 10 $ pour l'IA seule, les prix des modèles étaient dans le code, et la passerelle lisait « dépense du mois + pire coût » sans verrou : deux appels simultanés pouvaient passer ensemble au-dessus du plafond.

## Décision

- **Un plafond global en euros, TTC** (`budget_settings.monthly_cap_eur`, 10 € par défaut), qui couvre les coûts fixes saisis par Alex (`budget_fixed_costs` : serveur, stockage, domaine, abonnements) **et** l'IA.
- **Plafond de l'IA = le plus petit** de sa part (`ai_cap_eur`, 2,50 € par défaut) et de ce que laissent les coûts fixes. Des coûts fixes au-dessus du plafond arrêtent l'IA.
- **Conversion** : coût en dollars × euros pour un dollar × (1 + TVA). Par défaut 1 € le dollar et 21 % de TVA, ce qui surestime un peu la dépense ; Alex règle les deux. Le coût de chaque appel est figé en euros dans `ai_calls.cost_eur`.
- **Réservation** : avant l'appel, la passerelle prend un verrou de transaction (`pg_advisory_xact_lock`), additionne dépense du mois, réservations en cours et pire coût de l'appel, puis réserve ou refuse. Le coût réel remplace la réservation dans la transaction qui écrit le journal. Une réservation de plus de 15 minutes ne compte plus.
- **Prix des modèles en base** (`ai_model_prices`), modifiables dans Réglages › Budget ; la grille du code (`DEFAULT_PRICES`) sert de secours.
- **Réglages › Budget** : le mois en cours, la projection de fin de mois, les coûts fixes, l'IA par usage, les prix. Aucune donnée simulée.

## Conséquences

- 50 appels lancés ensemble ne dépassent jamais le plafond (test d'intégration `budget.integration.ts`).
- Le pire coût est estimé à partir d'un nombre de jetons approximatif : un appel peut coûter un peu plus que sa réservation. Le plafond reste respecté à quelques millièmes d'euro près.
- `ai_settings.monthly_budget_usd` n'est plus lu ; la colonne reste pour revenir en arrière.
- Les vues par agent, par module et par automatisation viendront avec les identités d'agents (lot 17).

## Alternatives écartées

- **Garder le dollar** : le Masterplan compte en euros, et les coûts fixes sont en euros.
- **Plafond vérifié après coup** : ne protège pas contre les appels simultanés.
- **Un verrou de ligne** (`SELECT … FOR UPDATE`) sur `budget_settings` : équivalent, mais bloque aussi les écritures des réglages ; le verrou consultatif ne gêne que les réservations.
