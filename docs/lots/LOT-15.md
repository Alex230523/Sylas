# Lot 15 — Couche d'actions et autorisation commune (première partie)

- **Branche** : `lot-15-actions`
- **Livré le** : 16 décembre 2026, pour recette
- **Décision** : [ADR 0045](../decisions/0045-couche-d-actions.md), avec la matrice d'autonomie de l'[ADR 0050](../decisions/0050-matrice-d-autonomie.md) et les membres de l'[ADR 0046](../decisions/0046-membres-et-espaces-partages.md)
- **Pourquoi maintenant** : les proches (lot 16) et les agents (lot 17) demandent une règle d'autorisation écrite une fois, au même endroit, pour toutes les portes.

## Ce qui change pour Alex

Rien à l'écran. Ce lot pose la fondation : SYLAS sait désormais **qui** demande une écriture (Alex, un Raccourci, un proche, une IA, son propre code) et décide au même endroit s'il en a le droit. Un refus s'inscrit au journal d'audit.

## Périmètre livré

| Fonction                                                                                                                                                                    | Où                                                   |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| Qui agit (`Principal`), déclaration d'une action, règle commune `authorize`                                                                                                 | `src/actions/action.ts`                              |
| `runAction` : entrée validée, autorisation, refus au journal (`action.denied`), une transaction par action                                                                  | `src/actions/run.ts`                                 |
| Catalogue : 14 actions (Tâches, entretien du sport, fenêtres de projet)                                                                                                     | `src/actions/registry.ts`, `tasks.ts`, `business.ts` |
| Porte des routes d'Alex : origine, session, corps JSON borné, action                                                                                                        | `src/server/actions.ts` (`ownerAction`)              |
| Routes migrées : `/api/tasks`, `/api/tasks/:id`, `/api/tasks/:id/plan`, `/api/tasks/quick`, `/api/capture` (Raccourci), `/api/sport/entretiens/:id/fait`, `/api/business/*` | `src/app/api/…`                                      |
| Règle ESLint : l'interface et la colle n'importent plus les fonctions d'écriture des modules migrés                                                                         | `eslint.config.mjs` (`writesGoThroughActions`)       |

## Règles

- **Alex** et **le code de SYLAS** peuvent tout. Un **jeton de Raccourci** ne peut que les actions de sa portée : la capture n'ajoute qu'une tâche « à trier », même si on lui demande autre chose. Un **proche** ne peut encore rien écrire (lot 16). Une **IA** suit la matrice : les tâches seule, l'agenda et l'argent sur validation (refusés tant que la validation n'est pas branchée, lot 17).
- Une entrée invalide répond `INVALID_INPUT` avant toute autorisation, sans rien écrire.
- Une action réussit ou échoue d'un bloc : l'entretien « fait » et sa tâche de rappel cochée partagent désormais une transaction (ils étaient écrits l'un après l'autre).

## Tests

- Unitaires : `tests/unit/actions.test.ts` (règle commune pour chaque genre de demandeur, catalogue).
- Intégration : `tests/integration/actions.integration.ts` (écriture et événement, annulation complète si l'action échoue en route, transaction de l'appelant, entrée invalide, refus au journal sans rien exécuter, jeton de capture).
- Bout en bout : les parcours existants des tâches, de la capture et des fenêtres passent par les nouvelles routes.

## Limites

- Les autres modules, le worker, les automatisations et les propositions de l'assistant écrivent encore directement : ils passent aux actions module par module (prochaines pull requests du lot).
- Row-Level Security (la seconde barrière de l'ADR 0046) viendra avec les membres, au lot 16.

## Retour arrière

Revenir au commit précédent : les routes rappellent le cœur directement. Aucune migration de base.
