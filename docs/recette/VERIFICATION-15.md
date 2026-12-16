# Recette du lot 15 — Couche d'actions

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

## 3. Deuxième partie : agenda, finances, budget, santé

### Vérifié automatiquement (16 décembre 2026)

| Contrôle                                           | Commande                   | Résultat                                                                        |
| -------------------------------------------------- | -------------------------- | ------------------------------------------------------------------------------- |
| Lint (dont la règle des actions), types, unitaires | `npm run check`            | Vert, 483 tests (3 nouveaux : politique de l'agenda, des finances, de la santé) |
| Intégration                                        | `npm run test:integration` | Vert, 415 tests (3 nouveaux : échéance et son événement, santé, budget)         |
| Bout en bout                                       | `npm run test:e2e`         | Vert, 92 parcours (agenda, finances, budget et santé passent par les actions)   |

### À vérifier par Alex (après `mettre-a-jour.sh`)

- [ ] Agenda : créer un événement, le déplacer, le supprimer ; il suit dans Apple Calendar.
- [ ] Finances : classer une transaction ; accepter ou écarter une proposition de Claude.
- [ ] Réglages › Budget : ajouter puis retirer un coût fixe.
- [ ] Santé : ajouter un vaccin (SYLAS redemande la connexion si elle date) ; « C'est pris » sur un créneau.
- [ ] Réglages › Sécurité › journal d'audit : aucun « action.denied ».

Signature : ☐ Alex, le ……

## 4. Troisième partie : mails, CRM, page Maison

### Vérifié automatiquement (16 décembre 2026)

| Contrôle                                           | Commande                   | Résultat                                                                   |
| -------------------------------------------------- | -------------------------- | -------------------------------------------------------------------------- |
| Lint (dont la règle des actions), types, unitaires | `npm run check`            | Vert, 485 tests (2 nouveaux : politique des mails, du CRM et de la Maison) |
| Intégration                                        | `npm run test:integration` | Vert, 418 tests (3 nouveaux : mails, CRM, Maison par les actions)          |
| Bout en bout                                       | `npm run test:e2e`         | Vert, 92 parcours                                                          |

### À vérifier par Alex (après `mettre-a-jour.sh`)

- [ ] Mails : marquer un mail traité, enregistrer puis envoyer une réponse, ranger un mail.
- [ ] CRM : créer une personne, noter un échange, la modifier ; la fiche suit dans iCloud.
- [ ] Maison : épingler un appareil, « Relire la maison ».
- [ ] Réglages › Sécurité › journal d'audit : aucun « action.denied ».

Signature : ☐ Alex, le ……

## 5. Quatrième partie : notes, voyages, journal, Hall of Fame

### Vérifié automatiquement (16 décembre 2026)

| Contrôle                                           | Commande                   | Résultat                                                              |
| -------------------------------------------------- | -------------------------- | --------------------------------------------------------------------- |
| Lint (dont la règle des actions), types, unitaires | `npm run check`            | Vert, 487 tests (2 nouveaux : journal ; notes, voyages, Hall of Fame) |
| Intégration                                        | `npm run test:integration` | Vert, 421 tests (3 nouveaux : notes et voyages, journal, bucket list) |
| Bout en bout                                       | `npm run test:e2e`         | Vert, 92 parcours                                                     |

### À vérifier par Alex (après `mettre-a-jour.sh`)

- [ ] Notes : écrire une note, la modifier, la retirer.
- [ ] Voyages : créer un voyage, ajouter une étape, relier une dépense.
- [ ] Journal : écrire l'entrée du jour, cocher une habitude.
- [ ] Hall of Fame : ajouter un billet, cocher une ligne de la bucket list.

Signature : ☐ Alex, le ……

## 6. Cinquième partie : sport, inventaire

### Vérifié automatiquement (16 décembre 2026)

| Contrôle                                           | Commande                   | Résultat                                         |
| -------------------------------------------------- | -------------------------- | ------------------------------------------------ |
| Lint (dont la règle des actions), types, unitaires | `npm run check`            | Vert, 489 tests (2 nouveaux : sport, inventaire) |
| Intégration                                        | `npm run test:integration` | Vert, 424 tests (2 nouveaux : sport, inventaire) |
| Bout en bout                                       | `npm run test:e2e`         | Vert, 92 parcours                                |

### À vérifier par Alex (après `mettre-a-jour.sh`)

- [ ] Sport : ajouter une séance à la main, confirmer une séance détectée, modifier la rotation.
- [ ] Inventaire : ajouter un objet avec sa photo, ranger un livre sur une étagère, noter un prêt.

Signature : ☐ Alex, le ……

## 7. Sixième partie : homestead

### Vérifié automatiquement (16 décembre 2026)

| Contrôle                                           | Commande                   | Résultat                                                                   |
| -------------------------------------------------- | -------------------------- | -------------------------------------------------------------------------- |
| Lint (dont la règle des actions), types, unitaires | `npm run check`            | Vert, 491 tests (2 nouveaux : politique du homestead, jeton « Homestead ») |
| Intégration                                        | `npm run test:integration` | Vert, 426 tests (2 nouveaux : Raccourci, espace par une IA)                |
| Bout en bout                                       | `npm run test:e2e`         | Vert, 92 parcours                                                          |

### À vérifier par Alex (après `mettre-a-jour.sh`)

- [ ] Homestead : ajouter un espace et un élément, déplacer une partie du plan 3D, noter un entretien fait.
- [ ] Raccourci « Pour le Homestead » : partager un lien ; il arrive « à trier ».

Signature : ☐ Alex, le ……

## 8. Septième partie : organisation et petits modules

### Vérifié automatiquement (16 décembre 2026)

| Contrôle                                           | Commande                   | Résultat                                                                |
| -------------------------------------------------- | -------------------------- | ----------------------------------------------------------------------- |
| Lint (dont la règle des actions), types, unitaires | `npm run check`            | Vert, 494 tests (1 nouveau : politique de l'organisation)               |
| Intégration                                        | `npm run test:integration` | Vert, 428 tests (2 nouveaux : lien et son audit, catégories et modèles) |
| Bout en bout                                       | `npm run test:e2e`         | Vert, 92 parcours                                                       |

### À vérifier par Alex (après `mettre-a-jour.sh`)

- [ ] Tâches : créer un projet, ajouter une catégorie, couper un modèle de tâches.
- [ ] Relier deux éléments depuis une fiche, puis défaire le lien.
- [ ] Liste des courses : ajouter, cocher, vider les articles cochés.

Signature : ☐ Alex, le ……
