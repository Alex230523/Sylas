# `src/domains/objectives` — objectifs réunis

Ce que la page **Objectifs** montre ([ADR 0074](../../../docs/decisions/0074-objectifs-reunis.md)). Ce dossier **lit** les objectifs des autres modules et les ramène à une même carte ; il n'écrit rien et n'a pas de table.

| Fichier       | Rôle                                                                                                                                               |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `format.ts`   | Pur : la carte d'un objectif (`ObjectiveCard`), le rythme (`paceOf`), le résumé (`summarize`), l'ordre de lecture.                                 |
| `overview.ts` | `loadObjectives` : objectifs de sport, objectifs de l'année et lecture (bibliothèque), en trois lectures ; `sportCard`, `lifeCard`, `readingFrom`. |

## Règles

- Un objectif se crée et se modifie dans son module d'origine ; la carte porte le lien (`href`).
- Ajouter une source : une fonction qui renvoie des `ObjectiveCard`, ajoutée à `loadObjectives`. Pas de copie de données.
- Rien de la zone Santé n'entre ici.
- « Aujourd'hui » est toujours reçu en paramètre.

Tests : `tests/unit/objectifs.test.ts`, `tests/integration/objectifs.integration.ts`, parcours `tests/e2e/objectifs.spec.ts` (projet `objectifs`).
