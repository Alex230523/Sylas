# `actions/` — la couche d'actions (lot 15, ADR 0045)

Toute écriture d'un module migré passe par une **action** : un nom (`tasks.create`), un schéma Zod, une règle d'autorisation commune, et une seule transaction où vivent ses écritures, ses événements et son audit. Les routes, les Raccourcis, et demain l'assistant, les agents et le worker l'appellent ; aucun ne touche les tables autrement.

## Fichiers

| Fichier       | Rôle                                                                                                                            |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `action.ts`   | `Principal` (qui agit), `defineAction`, `authorize` (la règle commune), `actorOf` (l'acteur du journal)                         |
| `run.ts`      | `runAction(db, principal, nom, entrée, meta)` : valide, autorise (un refus va au journal d'audit), exécute dans une transaction |
| `registry.ts` | Le catalogue : seules ces actions existent pour les portes                                                                      |
| `tasks.ts`    | Tâches : `tasks.create`, `tasks.capture`, `tasks.update`, `tasks.archive`, `tasks.plan` ; `sport.maintenance_done`              |
| `business.ts` | Fenêtres de projet : plafonds, journées défrayées, sponsors et subsides, versements                                             |

Côté Next.js, `ownerAction(request, nom, (corps) => entrée)` (`src/server/actions.ts`) fait origine, session, corps JSON borné et action d'un coup.

## Qui peut quoi

| Qui (`Principal`)                  | Règle                                                                                                                                                                              |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `owner` (Alex, sa session)         | Tout                                                                                                                                                                               |
| `system` (worker, automatisation…) | Tout : c'est du code de SYLAS, jamais une requête venue de dehors                                                                                                                  |
| `token` (Raccourci iOS)            | Seulement les actions de sa portée (`tokenScopes`) ; la capture n'ajoute qu'« à trier »                                                                                            |
| `member` (proche invité)           | Rien, jusqu'aux espaces partagés du lot 16 ([ADR 0046](../../docs/decisions/0046-membres-et-espaces-partages.md))                                                                  |
| `agent` (IA qui agit)              | Selon `agents` : `autonomous`, `validation` (refusé tant que la validation n'est pas branchée, lot 17), `forbidden` ([ADR 0050](../../docs/decisions/0050-matrice-d-autonomie.md)) |

Un refus répond `FORBIDDEN` et s'inscrit au journal d'audit (`action.denied` : quelle action, quel genre de demandeur, pourquoi), en dehors de toute transaction pour rester même si l'appelant annule.

## Ajouter une action

1. La fonction d'écriture reste dans son module (`src/domains/…`), avec son `emitEvent` et son `audit`.
2. La déclarer ici avec `defineAction` : nom `module.verbe`, module du catalogue, phrase en français, effet, politique pour les agents selon l'ADR 0050, schéma d'entrée.
3. L'ajouter au catalogue (`registry.ts`), clé = nom.
4. Faire passer la route par `ownerAction`, et ajouter la fonction d'écriture à la liste `writesGoThroughActions` d'`eslint.config.mjs`.
5. `tests/unit/actions.test.ts` vérifie le catalogue ; un test d'intégration du module vérifie l'écriture.

## Pas encore migré

Les autres modules (agenda, mails, santé, finances, maison…), le worker, les automatisations et l'exécution des propositions de l'assistant appellent encore le cœur directement. Ils passent aux actions module par module ; les propositions deviendront le chemin « sur validation » des agents au lot 17.
