# Recette du lot 15 — Couche d'actions (première partie)

## 1. Vérifié automatiquement (16 décembre 2026)

| Contrôle                                           | Commande                   | Résultat                                                        |
| -------------------------------------------------- | -------------------------- | --------------------------------------------------------------- |
| Lint (dont la règle des actions), types, unitaires | `npm run check`            | Vert, 480 tests (6 nouveaux : `actions.test.ts`)                |
| Intégration                                        | `npm run test:integration` | Vert, 412 tests (6 nouveaux : `actions.integration.ts`)         |
| Bout en bout                                       | `npm run test:e2e`         | Vert, 92 parcours (tâches, capture et fenêtres par les actions) |

## 2. À vérifier par Alex (après `mettre-a-jour.sh`)

- [ ] Créer, cocher, modifier et archiver une tâche depuis Aujourd'hui et depuis Tâches : rien n'a changé.
- [ ] « Dis Siri, note dans SYLAS… » : la tâche arrive « à trier ».
- [ ] Placer une tâche dans l'agenda : l'événement apparaît dans Apple Calendar.
- [ ] Une fenêtre de projet : noter une journée défrayée, un sponsor, un versement.
- [ ] Réglages › Sécurité › journal d'audit : les écritures du jour y sont ; aucun « action.denied » (personne d'autre que toi n'écrit).

Signature : ☐ Alex, le ……
