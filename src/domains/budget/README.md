# `src/domains/budget` — Budget de SYLAS (lot 13)

Ce que SYLAS coûte par mois, en euros TTC, contre un plafond strict qui couvre les coûts fixes et l'IA. Cahier des charges : [budget.md](../../../docs/cahier-des-charges/budget.md). Décision : [ADR 0044](../../../docs/decisions/0044-budget-en-euros.md).

Ce n'est pas un module avec interrupteur : le budget s'applique toujours. La réservation des appels à l'IA vit dans [`src/ai/budget.ts`](../../ai/budget.ts), au plus près de la passerelle ; ce dossier gère ce qu'Alex règle et ce qu'il lit.

## Fichiers

| Fichier     | Rôle                                                                                                                                                |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `budget.ts` | Réglages (plafond global, part de l'IA, taux, TVA), coûts fixes (ajout, modification, suppression), projection de fin de mois (pure), `monthBudget` |

## Tables

| Table                    | Contenu                                                                     |
| ------------------------ | --------------------------------------------------------------------------- |
| `budget_settings`        | Une ligne : plafond global, part de l'IA, euros pour un dollar, TVA de l'IA |
| `budget_fixed_costs`     | Coûts récurrents hors IA, TTC par mois, suspendables                        |
| `ai_model_prices`        | Prix des modèles (dollars par million de jetons) et date du relevé          |
| `ai_budget_reservations` | Pire coût des appels en cours ; ne compte plus après 15 minutes             |

## Événements

`budget.settings_updated`, `budget.fixed_cost_changed`, `ai.prices_updated` : jamais un montant ni un fournisseur.
