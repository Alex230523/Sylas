# Recette du lot 04 — Finances

## 1. Vérifié automatiquement (3 décembre 2026)

Sur la machine de développement (Node.js 22.23, PostgreSQL 18.6 embarqué, serveur d'Actual 26.11.0 lancé par les tests, Chrome for Testing), branche `lot-04-finances` :

| Contrôle                                  | Commande                                              | Résultat                                                                                                                                                                                                                                                                         |
| ----------------------------------------- | ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lint, mise en forme, types                | `npm run check`                                       | Aucune erreur                                                                                                                                                                                                                                                                    |
| Tests unitaires                           | `npm test`                                            | 23 fichiers, 216 tests réussis (14 nouveaux : montants et mois, empreinte, adresse d'Actual, décision du classement, prompt et validation de la réponse de Claude, paiements réguliers, rappels fiscaux ; versions d'Actual alignées)                                            |
| Migrations                                | `npm run db:migrate` ×2                               | 0017 appliquée ; la seconde exécution n'applique rien                                                                                                                                                                                                                            |
| Données de démonstration                  | `npm run demo:seed` ×2 (avec `SYLAS_ENCRYPTION_KEYS`) | Un budget « Perso (démo) » lu par le vrai code de synchro (comptes, six mois de transactions, un abonnement, une proposition de Claude, un classement fait seul, un dépassement, un accès bancaire qui finit dans 10 jours) ; la seconde exécution ne crée rien                  |
| Tests d'intégration (PostgreSQL 18)       | `npm run test:integration`                            | 23 fichiers, 243 tests réussis (29 nouveaux), dont **Actual réel** : le vrai serveur 26.11.0 et la vraie bibliothèque (`actual.integration.ts`)                                                                                                                                  |
| Construction de production                | `npm run build` (dans `npm run test:e2e`)             | Réussie ; 5 pages et 10 routes API ajoutées                                                                                                                                                                                                                                      |
| Parcours de bout en bout + axe            | `npm run test:e2e`                                    | 31 tests réussis (4 nouveaux), captures comprises ; aucune violation WCAG 2.2 AA sur Réglages › Finances (avant et pendant le branchement), Finances, Transactions, fiche d'une transaction, Revue du mois, cockpit                                                              |
| Dépendances                               | `npm audit --omit=dev`, `npm audit`                   | 0 vulnérabilité dans ce qui part en production ; 3 modérées dans les outils de développement (`minimatch` par `@actual-app/sync-server`, serveur d'Actual des tests)                                                                                                             |
| Écrans                                    | Captures grand écran et iPhone (`SYLAS_E2E_CAPTURES`) | Finances, Transactions, Revue, Réglages › Finances conformes au design HUD ; graphique du patrimoine à la largeur de l'écran ; sur iPhone, la date passe sous le bénéficiaire et le montant reste lisible                                                                        |
| Intégration continue (pull request n° 29) | GitHub Actions                                        | Trois jobs verts : vérifications, bout en bout, images Docker avec le service `actual` démarré (`cap_drop: ALL`) ; sauvegarde « dump … + Paperless + Actual », test de restauration « Actual : 1 base(s) intègre(s), 0 budget(s) », extraction contrôlée par `restore-actual.sh` |

Ce que les tests prouvent notamment :

- **Branchement** : le mot de passe d'Actual est essayé avant d'être gardé (refusé, serveur jamais ouvert, injoignable : trois messages clairs) ; les budgets supprimés ne sont pas proposés ; un budget chiffré demande son mot de passe de chiffrement ; la session ouverte pour lister les budgets est refermée ; changer le mot de passe le recopie dans chaque budget suivi.
- **Lecture** : comptes, catégories, transactions (parts d'une ventilation comprises) et budget du mois rangés dans SYLAS, chaque transaction devenant un élément du contexte de son budget ; rejouer ne change rien ; un premier import se range par tranches ; une transaction qui disparaît d'Actual est archivée, et une ventilation annulée ne bloque pas la synchro ; changer l'entité d'un budget déplace ses transactions.
- **Écriture** : une catégorie choisie part une seule fois ; **si Alex l'a changée dans Actual entre-temps, Actual gagne** ; un envoi interrompu n'est pas pris pour un conflit ; Actual injoignable : l'écriture attend, sans rien perdre ; mot de passe refusé → « à réautoriser ».
- **Synchro bancaire** : demandée toutes les 8 heures (pas avant), échec noté et notifié une fois par jour, coupée si l'intervalle vaut 0.
- **Classement par Claude** : appliqué seul seulement si confiance ≥ 0,9 **et** montant ≤ 500 € (une rentrée de 2 500 € est proposée) ; proposé sinon ; rien sous 0,5 ; virements, soldes d'ouverture, comptes hors budget et transactions de plus de 90 jours jamais envoyés ; contenu bancaire entre balises (une note qui donne un ordre ne change rien) ; habitude d'Alex jointe, jamais celle de Claude ; ni bénéficiaire ni montant dans le journal ; trois appels ratés au plus ; sans clé, rien n'est marqué ; réglages respectés ; une catégorie changée dans Actual retire la proposition ; annuler un classement le rend « à classer » et ne le repropose plus.
- **Avances** : seule une dépense peut l'être ; tâche « Se faire rembourser 620,00 € par Tigerstorm » dans le contexte de l'entité, liée à la transaction ; changer d'entité ou retirer la marque annule la tâche ouverte.
- **Règles** : une tâche 14 jours avant la fin d'un accès bancaire (une seule), et une quand Actual demande de relier un compte ; revue du mois dans la première semaine (une par mois) ; rappels fiscaux dans leur fenêtre, une fois par an, avec la date limite de 2027 et les plafonds de 2026.
- **Écrans** : budgets, à classer, propositions, patrimoine (calcul vérifié), dépassements, paiements réguliers (mensuels et annuels, montant stable, encore en cours), revue du mois, filtres invalides qui retombent sur le défaut, fiche d'une transaction ouverte depuis la recherche.

## Limites de cette vérification

- **Banques réelles** : Enable Banking ne tourne qu'avec les vraies banques d'Alex ; SYLAS est vérifié contre un faux budget qui reproduit ce qu'Actual rend (synchro bancaire comprise) et contre le vrai serveur d'Actual sans banque.
- **Le service Docker `actual`** (image `actualbudget/actual-server`, `cap_drop: ALL`) et la sauvegarde de `data/actual` sont vérifiés par la CI (budget vide, sans banque), pas sur cette machine (pas de Docker).
- **Claude réel** : le classement est vérifié contre la fausse API ; la qualité des catégories proposées se jugera sur les vraies transactions (partie 2).

## 2. À vérifier par Alex (NAS, Mac, iPhone)

Prérequis : recettes des lots 00 à 03 validées ; lot 04 déployé ([mise à jour sur le NAS](../lots/LOT-04.md#mise-à-jour-sur-le-nas)) ; worker en marche.

### Actual Budget sur le NAS

- [ ] `docker compose --profile finances up -d` : `https://<domaine>:8020` s'ouvre depuis le Mac et l'iPhone (Tailscale), et pas depuis Internet.
- [ ] Mot de passe d'Actual choisi et rangé dans Bitwarden ; budgets « Perso », « Tigerstorm » et « Prêt » créés avec leurs comptes et catégories ([runbook](../runbooks/installer-actual-budget.md)).
- [ ] Enable Banking : application de production avec l'adresse de retour `https://<domaine>:8020/enablebanking/auth_callback` ; Application ID et fichier de clé dans Bitwarden ; réglée dans Actual.
- [ ] Chaque compte relié (Link account → Enable Banking) ; les transactions des dernières semaines arrivent dans Actual. Noter toute banque non couverte et le prix du mode restreint.

### Brancher SYLAS

- [ ] Réglages › Finances : mot de passe essayé, les trois budgets listés avec la bonne entité devinée ; « Suivre ces budgets ».
- [ ] Centre des connecteurs : trois connecteurs « Actual · … », à jour dans les 15 minutes.
- [ ] Finances : soldes justes (comparer avec Actual) ; patrimoine net plausible (comptes « hors budget » compris).
- [ ] Accès bancaires : date du jour notée pour chaque compte relié ; la fin (dans 90 jours) apparaît dans Réglages › Finances et dans le centre des connecteurs.

### Classement par Claude

- [ ] Dans les heures qui suivent : des transactions courantes (supermarché, carburant…) classées seules, visibles dans « Classées seules par Claude » ; les grosses (plus de 500 €) et les douteuses proposées.
- [ ] Accepter une proposition, écarter une autre, classer une transaction à la main → les catégories apparaissent dans Actual dans la minute.
- [ ] Annuler un classement fait par Claude → la transaction redevient « à classer », dans SYLAS et dans Actual.
- [ ] Changer une catégorie dans Actual juste après l'avoir choisie dans SYLAS → c'est celle d'Actual qui reste.
- [ ] Réglages › IA : l'usage « Classement des transactions » apparaît, avec un coût de quelques centimes.

### Le reste

- [ ] Une dépense faite pour Tigerstorm : « Avancée pour » Tigerstorm → tâche « Se faire rembourser … » dans Tigerstorm, liée à la transaction.
- [ ] Revue du mois (`/finances/revue`) : rentrées, dépenses, dépassements, paiements réguliers justes.
- [ ] La tâche « Épargne-pension 2026 » est apparue dans Perso (règle « Rappels fiscaux ») ; au début de janvier, la tâche « Revue des finances de décembre 2026 ».
- [ ] Huit heures plus tard au plus : la synchro bancaire a été demandée (Finances › Banques) et de nouvelles transactions sont arrivées sans rien faire.
- [ ] iPhone : Finances et « À classer » lisibles, classer une transaction au doigt.
- [ ] Sauvegarde de la nuit : « dump de … octets + Paperless + Actual » ; `docker compose run --rm backup restore-test.sh` : « Actual : … base(s) intègre(s), 3 budget(s) ».

## Remarques

_(à compléter pendant la recette)_

## Validation

- [ ] Lot 04 validé par Alex le ………… — la pull request peut être fusionnée (après celle du lot 03) et le lot 05 (Sport et journal) peut commencer.
