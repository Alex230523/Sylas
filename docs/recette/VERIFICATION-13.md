# Recette du lot 13 — Remise à plat (Masterplan 2.0)

## 1. Vérifié automatiquement (15 décembre 2026)

Sur la machine de développement (Node.js 22, PostgreSQL 18 embarqué, Chrome for Testing), branche `lot-13-remise-a-plat` :

| Contrôle                            | Commande                                    | Résultat                                                                                                                                                           |
| ----------------------------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Lint, mise en forme, types          | `npm run check`                             | Aucune erreur                                                                                                                                                      |
| Tests unitaires                     | `npm test`                                  | 44 fichiers, 443 tests réussis (6 nouveaux : `budget.test.ts` — conversion, plafond appliqué, projection, grille de prix)                                          |
| Tests d'intégration (PostgreSQL 18) | `npm run test:integration`                  | 39 fichiers, 402 tests réussis (10 nouveaux : `budget.integration.ts` ; `ai.integration.ts` passe au plafond en euros)                                             |
| Construction de production          | `npm run build`                             | Réussie ; une page (`/reglages/budget`) et quatre routes API (`/api/budget/settings`, `/api/budget/fixed-costs`, `/api/budget/fixed-costs/[id]`, `/api/ai/prices`) |
| Parcours de bout en bout + axe      | `npm run test:e2e`                          | 86 tests réussis (2 nouveaux parcours du lot 13) ; aucune violation WCAG 2.2 AA sur Réglages › Budget                                                              |
| Écrans                              | Captures grand écran (`SYLAS_E2E_CAPTURES`) | Réglages › Budget                                                                                                                                                  |
| Dépendances                         | —                                           | Aucune nouvelle dépendance                                                                                                                                         |

Ce que les tests prouvent notamment :

- **50 appels simultanés à l'IA** ne dépassent jamais le plafond, et ne laissent aucune réservation derrière eux ; 50 réservations simultanées n'en laissent passer que celles qui tiennent.
- **Plafond appliqué** : 10 € de plafond, 8,75 € de coûts fixes → 1,25 € pour l'IA ; des coûts fixes au-dessus du plafond arrêtent l'IA sans rien envoyer.
- **Euros** : chaque appel est compté au taux et à la TVA du moment, et le reste dans l'historique.
- **Prix en base** : un prix modifié sert au coût de l'appel suivant ; un modèle inconnu est refusé.
- **Événements et audit** : sans montant ni fournisseur dans les événements.

Corrigés au passage (tests de bout en bout qui échouaient selon la date ou le rythme) :

- `lot-07` : la tâche du « Calendrier potager » tombe le 15 du mois, ou le jour même à partir du 15 ; le test la cherchait toujours dans « À venir ».
- Santé › Dossier : le formulaire « Ajouter une prise de sang » se refermait au rafraîchissement qui suit le premier enregistrement, et emportait la confirmation (`src/components/disclosure.tsx`).

## Limites de cette vérification

- Aucun appel réel à l'API d'Anthropic : un faux serveur répond.
- Le taux euro-dollar et la TVA réellement facturée sont à vérifier sur la première facture.

## 2. À vérifier par Alex (Mac, puis serveur)

Prérequis : lot 13 installé (migration 0033).

### Réglages › Budget

- [ ] Réglages › Budget s'ouvre : 10 € de plafond, 2,50 € pour l'IA, 1 € le dollar, 21 % de TVA.
- [ ] Régler le taux euro-dollar du jour ; vérifier la TVA sur une facture d'Anthropic (0 % si elle n'en porte pas).
- [ ] Ajouter le serveur dès qu'il existe (Hetzner CX23, 7,25 € TTC) : « Ce mois-ci » le compte, la part de l'IA reste 2,50 €.
- [ ] Les prix des modèles correspondent à la page d'Anthropic du jour.

### IA

- [ ] Réglages › IA rappelle le plafond en euros et renvoie vers Budget.
- [ ] Après quelques jours d'usage, le coût par usage paraît plausible (tri, briefing, assistant).

Recette validée par Alex le : \_\_\_\_\_\_\_\_
