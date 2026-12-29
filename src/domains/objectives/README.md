# `src/domains/objectives` — objectifs réunis

Ce que la page **Objectifs** montre ([ADR 0074](../../../docs/decisions/0074-objectifs-reunis.md)). Ce dossier **lit** les objectifs des autres modules et les ramène à une même carte ; il ne recopie rien. Seul **Apprendre** ([ADR 0075](../../../docs/decisions/0075-apprendre.md)) a ses tables : `learning_goals`, `learning_steps`, `learning_time`.

| Fichier              | Rôle                                                                                                                                                                                                                                        |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `format.ts`          | Pur : la carte d'un objectif (`ObjectiveCard`), le rythme (`paceOf`), le résumé (`summarize`), l'ordre de lecture.                                                                                                                          |
| `overview.ts`        | `loadObjectives` : objectifs de sport, objectifs de l'année et lecture (bibliothèque), en trois lectures ; `sportCard`, `lifeCard`, `readingFrom`.                                                                                          |
| `learning-format.ts` | Pur : sortes, états, `formatMinutes`, `learningPercent`, `learningDetail`.                                                                                                                                                                  |
| `learning.ts`        | Apprentissages : fiche, plan, temps saisi, tâche reliée ; le temps des séances de concentration se lit depuis les tâches reliées ; `learningCard`.                                                                                          |
| `career.ts`          | Objectifs de carrière ([ADR 0076](../../../docs/decisions/0076-objectifs-de-carriere.md)) : table `career_goals`, cadres (`careerFrames`), mesure tenue à la main, `careerCard`.                                                            |
| `finance.ts`         | Objectifs de finance ([ADR 0077](../../../docs/decisions/0077-objectifs-de-finance.md)) : tables `finance_goals`, `finance_goal_accounts` ; montants lus dans Finances (comptes, patrimoine, budget du mois) ; `financeCard`, `budgetPace`. |
| `pilotage.ts`        | Pilotage ([ADR 0078](../../../docs/decisions/0078-pilotage-des-objectifs.md)) : groupes de rythme, prochaine action (première tâche ouverte reliée), bilans du mois (`objective_reviews`).                                                  |

## Règles

- Un objectif se crée et se modifie dans son module d'origine ; la carte porte le lien (`href`).
- Ajouter une source : une fonction qui renvoie des `ObjectiveCard`, ajoutée à `loadObjectives`. Pas de copie de données.
- Une écriture d'un apprentissage passe par une action `objectives.*` (`src/actions/objectives.ts`) ; elle émet `objective.learning_changed`, sans contenu.
- Rien de la zone Santé n'entre ici.
- « Aujourd'hui » est toujours reçu en paramètre.

Tests : `tests/unit/objectifs.test.ts`, `tests/integration/objectifs.integration.ts`, `tests/integration/objectifs-apprendre.integration.ts`, `tests/integration/objectifs-carriere.integration.ts`, `tests/integration/objectifs-finance.integration.ts`, `tests/integration/objectifs-pilotage.integration.ts`, parcours `tests/e2e/objectifs.spec.ts` (projet `objectifs`).
