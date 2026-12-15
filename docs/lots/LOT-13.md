# Lot 13 — Remise à plat (Masterplan 2.0)

- **Branche** : `lot-13-remise-a-plat`
- **Livré le** : 15 décembre 2026, pour recette
- **Modules** : IA (lot 2), Réglages
- **Demande d'Alex** : le Masterplan 2.0 ; première étape après l'audit du 15 décembre 2026 (document « SYLAS — Masterplan 2.0 : audit, écarts et plan »).
- **Choix d'Alex** : hébergement local puis Hetzner puis NAS ; sauvegardes sur Google Drive ; pas de point d'entrée public par défaut ; cinq proches au plus et cinq espaces partagés ([MASTERPLAN.md](../MASTERPLAN.md)).

## Périmètre livré

| Fonction                                                                                                 | Où dans le code                                                                   | Où dans l'interface                      |
| -------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | ---------------------------------------- |
| Plafond global en euros (10 €), part de l'IA (2,50 €), taux euro-dollar et TVA réglables                 | `budget_settings`, `src/ai/budget.ts`, `src/domains/budget/budget.ts`             | Réglages › Budget › « Plafonds »         |
| Coûts fixes (serveur, stockage, domaine, abonnements) : ajouter, suspendre, supprimer                    | `budget_fixed_costs`, `createFixedCost`, `updateFixedCost`, `deleteFixedCost`     | Réglages › Budget › « Coûts fixes »      |
| Plafond de l'IA = le plus petit de sa part et de ce que laissent les coûts fixes                         | `effectiveAiCapEur`                                                               | Réglages › Budget, Réglages › IA         |
| Réservation du pire coût sous verrou avant chaque appel ; coût réel à la place, dans la même transaction | `reserveAiBudget`, `releaseAiReservation`, `ai_budget_reservations`, `gateway.ts` | —                                        |
| Coût de chaque appel figé en euros                                                                       | `ai_calls.cost_eur`                                                               | Réglages › IA, Réglages › Budget         |
| Prix des modèles en base, modifiables ; grille du code en secours                                        | `ai_model_prices`, `src/ai/prices.ts`, `DEFAULT_PRICES`                           | Réglages › Budget › « Prix des modèles » |
| Le mois en un coup d'œil : engagé, IA par usage, projection de fin de mois                               | `monthBudget`, `forecastMonth`                                                    | Réglages › Budget › « Ce mois-ci »       |
| Fichier directeur, huit ADR, fiche d'évaluation des connecteurs                                          | `docs/MASTERPLAN.md`, ADR 0043 à 0050, `cahier-des-charges/integrations.md`       | —                                        |

## Décisions prises dans ce lot

- [ADR 0044](../decisions/0044-budget-en-euros.md), mise en œuvre ici : budget en euros, réservation, prix en base.
- [ADR 0043](../decisions/0043-profils-de-deploiement.md), [0045](../decisions/0045-couche-d-actions.md) à [0050](../decisions/0050-matrice-d-autonomie.md) : décisions du Masterplan 2.0, mises en œuvre aux lots 14 à 19.
- Les ADR 0002, 0004, 0008, 0009, 0010, 0011, 0015, 0017 et 0019 renvoient vers celles qui les complètent ou les remplacent en partie.

## Données

- Migration `0033_budget_en_euros.sql` : `budget_settings`, `budget_fixed_costs`, `ai_model_prices` (prix d'Anthropic relevés le 15/12/2026), `ai_budget_reservations`, colonne `ai_calls.cost_eur` (les appels d'avant comptés à 1,21 € le dollar).
- Événements : `budget.settings_updated` (les champs changés), `budget.fixed_cost_changed` (action et sorte), `ai.prices_updated` (le modèle) — jamais un montant ni un fournisseur.
- Audit : les trois mêmes actions.

## Limites

- Le pire coût d'un appel repose sur une estimation du nombre de jetons : un appel peut coûter un peu plus que ce qu'il a réservé.
- Le taux euro-dollar n'est pas lu en ligne : il se règle à la main (1 par défaut, prudent).
- Pas encore de vue par agent ni par automatisation : elles viennent avec les identités d'agents (lot 17).
- `ai_settings.monthly_budget_usd` reste en base sans être lu, pour revenir en arrière.

## Corrigés au passage

- Test `lot-07` : la tâche du « Calendrier potager » est cherchée dans « Aujourd'hui » à partir du 15 du mois (elle échouait chaque mois du 15 au 31).
- Santé › Dossier : « Ajouter une prise de sang » reste ouvert après un enregistrement, avec sa confirmation (`src/components/disclosure.tsx`).

## Retour arrière

Revenir à la version précédente de l'application suffit : elle relit `monthly_budget_usd` et ignore les nouvelles tables. La migration ne supprime rien.
