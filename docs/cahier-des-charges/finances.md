# Finances

| Lot | Difficulté | Urgence | État                       | Identifiant |
| --- | ---------- | ------- | -------------------------- | ----------- |
| 4   | 4/5        | 3/5     | Livré, en recette (lot 04) | `finances`  |

Les transactions arrivent seules, l'IA les classe, Alex valide en un quart d'heure par semaine. Le budget vit dans Actual Budget.

## Fonctionnalités

- Comptes perso et ASBL (un budget par entité : perso, Tigerstorm, Prêt). — **Livré** ([ADR 0026](../decisions/0026-finances-actual-budget.md)) : un connecteur par budget, avec le contexte de son entité ; Volte n'a pas de budget (choix d'Alex).
- Transactions qui arrivent seules. — **Livré** : Enable Banking relié dans Actual (mode restreint) ; SYLAS demande la synchro bancaire toutes les 8 heures et relit Actual toutes les 15 minutes. Fichiers CSV, OFX ou CAMT importés dans Actual en secours.
- Catégorisation automatique (contexte perso/ASBL), apprise des corrections. — **Livré** ([ADR 0027](../decisions/0027-classement-par-claude.md)) : règles d'Actual d'abord, puis Claude, qui pose seul quand il est sûr (90 % et 500 € au plus), sinon propose ; l'habitude d'Alex par bénéficiaire guide Claude ; tout est annulable.
- Abonnements et hausses de prix. — **Livré en partie** : abonnements détectés dans la revue du mois (mensuels et annuels, montant stable) ; l'alerte sur une hausse de prix reste à faire.
- Objectifs d'épargne, patrimoine net mensuel. — **Patrimoine livré** (calculé depuis les transactions, graphique sur 12 mois) ; les objectifs d'épargne se tiennent dans Actual (catégories d'épargne).
- Factures rapprochées des transactions. — **À venir** : un lien manuel (fiche d'une transaction › Liens) existe déjà ; le rapprochement automatique avec Paperless viendra avec l'Inventaire.
- Historique du budget. — **Livré** (9 décembre 2026) : sur la page Finances, les douze derniers mois des budgets perso, catégorie de dépense par catégorie (dépensé / prévu, cases dépassées surlignées). Chaque mois passé est la photo gardée à sa fin ; un budget suivi depuis peu reçoit d'un coup ses douze derniers mois.
- Revue mensuelle guidée, rappels fiscaux belges. — **Livré** : tâche « Revue des finances » au début du mois et page `/finances/revue` ; attestations (mars), déclaration (mai, date limite de l'année quand elle est connue), épargne-pension (décembre).
- Avances faites pour une ASBL. — **Livré** : une dépense marquée « avance » crée la tâche « Se faire rembourser » dans le contexte de l'entité.

- Prévision commune (plan unique 25). — **En revue** : par casquette de budget, jamais mélangées, le solde des comptes du budget daté de la dernière synchro, le passé du mois, le reste à venir, la fin de mois et les 30 jours glissants, en centimes (`forecast.ts`, `projection.ts`). Les mouvements à venir viennent d'Actual (datés après la synchro), des factures reçues par mail (montant et échéance lus, ni notées payées ni retrouvées en banque) et des abonnements détectés (estimés, sauf si Actual annonce déjà le même bénéficiaire à quinze jours près). Les virements entre comptes du budget s'annulent ; un virement vers un compte hors budget baisse le disponible sans être une dépense. Chaque périmètre nomme ses sources et leur date de synchro ; une source en panne garde ses chiffres datés et rend la prévision « partielle ». Mêmes chiffres pour les cartes d'Aujourd'hui (solde, entrées, sorties, prévu) et de la page Finances (solde, prévu, entrées, sorties), chacune marquée réel, prévu ou mixte ; les écrans les reprennent aux étapes 26 et 27 (page Aujourd'hui : `todayFinance`, `src/domains/finances/today.ts`, un bloc par périmètre).

- Page Finances (plan unique 26, maquette M7). — **En revue** : la prévision de l'étape 25 en tête, un périmètre à la fois (« Comptes »), quatre vues sans rechargement — vue rapide (solde, prévu, entrées, sorties ; six mois réels puis trois mois prévus en barres, le mois en cours distingué, un mois vide dit « pas de données » ; les 30 prochains jours datés et signés), solde prévu (courbe jour par jour du 1er du mois à la fin du mois suivant, réel puis prévu, creux à venir nommé, valeurs en tableau), catégories (toutes, part du total, écart à la moyenne des trois mois d'avant), abonnements (échéancier des abonnements détectés, coût par mois et par an). Patrimoine net, budgets, à classer, dépassements, banques et historique gardés dessous.

### Biens immobiliers (27 décembre 2026, [ADR 0068](../decisions/0068-biens-immobiliers.md))

- **Finances › Biens immobiliers** (`/finances/biens`) : les logements qu'Alex possède, loue ou étudie. Un bien a un type, un rôle (propriétaire ou locataire), un état (à l'étude, en cours, ancien), une adresse, un prix, des frais, une valeur estimée, une part.
- **« J'utilise ce logement »** : case de la fiche ; l'écran montre alors ce que le logement coûte, pas un rendement.
- **Baux** : l'autre partie (fiche des Contacts ou simple nom), début, terme, départ, loyer, charges (provision ou forfait), garantie, jour de paiement, préavis, date d'enregistrement, état des lieux. La fiche du contact montre le bien.
- **Charges par an** : montant par mois, trimestre ou an, ramené à l'année ; refacturée au locataire ou non.
- **Ce que le bien rapporte** : loyers des baux en cours moins charges, rendement brut et net sur le prix et les frais ; sans bail, simulation avec le loyer attendu, dite estimée. Avant impôt et prêt.
- **Remarques** : logement vide, bail qui arrive à son terme dans six mois, terme dépassé.
- **Liens** : documents (bail, acte), et tout autre élément (tâche, contact, événement, transaction, objet).
- **Prêt et simulateur d'achat** ([ADR 0069](../decisions/0069-pret-et-simulateur-d-achat.md)) : essais de prix, apport, taux, durée et loyer sans rien écrire ; prêt gardé sur le bien (mensualité, capital restant dû, intérêts) ; reste par mois et rendement sur l'apport ; comparaison des projets à l'étude ; le patrimoine net compte les biens possédés (valeur moins capital restant dû).
- **Problèmes et travaux** ([ADR 0070](../decisions/0070-problemes-et-travaux-d-un-bien.md)) : un problème par page, avec son état, sa tâche (terminée quand il est réglé), son devis et son coût, qui paie, l'artisan, ses photos et documents, ses échanges ; total de l'année sur le bien, à part des charges.
- **Montants réels** ([ADR 0071](../decisions/0071-montants-reels-d-un-bien.md)) : reçu, payé et net réel de l'année, depuis les transactions d'Actual rattachées (une par une, par une règle sur le libellé, ou par un problème) et les saisies à la main ; alerte quand un loyer attendu ne se voit pas.
- **Repères par région** ([ADR 0072](../decisions/0072-reperes-par-region.md)) : à Bruxelles et en Wallonie, échéance d'enregistrement du bail, conditions et calcul de l'indexation du loyer (indices santé saisis à la main), formules adaptées signalées sans être calculées ; PEB et revenu cadastral sur la fiche. Sources citées, pas un avis juridique.
- **Rappels sur Aujourd'hui** ([ADR 0073](../decisions/0073-rappels-des-biens-sur-aujourdhui.md)) : les constats d'un bien en cours remontent dans « À savoir », sans montant, six lignes au plus.

## Données et connecteurs

Actual Budget 26.12.0 (`@actual-app/api` dans le worker, API HTTP du serveur au branchement), Enable Banking (dans Actual, PSD2, mode restreint), fichiers bancaires importés dans Actual. Notion « Finance Tracker » : **pas importé** (choix d'Alex).

## Automatisations

| Automatisation              | Déclencheur → résultat                                                                                                        | Lot | État                         |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | --- | ---------------------------- |
| Budgets synchronisés        | Toutes les 15 minutes → comptes, catégories, transactions et budget du mois (douze mois au premier passage) copiés dans SYLAS | 4   | Livré                        |
| Synchro bancaire            | Toutes les 8 heures → Actual interroge les banques (Enable Banking) ; un échec est notifié une fois par jour                  | 4   | Livré                        |
| Classement des transactions | Transaction sans catégorie → Claude pose seul quand il est sûr, sinon propose                                                 | 4   | Livré                        |
| Consentements bancaires     | 14 jours avant la fin d'un accès bancaire, ou quand Actual demande de relier un compte → tâche avec la marche à suivre        | 4   | Livré                        |
| Revue mensuelle             | Début du mois → tâche de 20 minutes « Revue des finances »                                                                    | 4   | Livré                        |
| Rappels fiscaux             | Mars, mai, décembre → attestations, déclaration, épargne-pension                                                              | 4   | Livré                        |
| Abonnements et hausses      | Paiement régulier détecté → liste dans la revue ; alerte si le montant augmente                                               | 4   | Liste livrée, alerte à venir |
| Relier une transaction      | Transaction → voyage, objet ou phase Homestead concernés                                                                      | 6+  | À venir (lien manuel)        |

## Éléments

Types inscrits dans la table `items` (catalogue `src/lib/items/kinds.ts`) : `transaction` (Transaction) ; `subscription` (Abonnement) reste réservé (les abonnements sont calculés, pas stockés).

## Liens avec les autres modules

Tâches (avances, consentements, revue, rappels fiscaux), Cockpit (soldes, à classer), Connecteurs (état de chaque budget, fin d'accès bancaire), IA (coût du classement), Documents (factures, lien manuel), Voyages, Inventaire, Homestead (plus tard).

## Notes

Les montants sont en centimes, comme dans Actual. SYLAS n'écrit que la catégorie d'une transaction (et demande la synchro bancaire) ; montant, date, note et comptes se changent dans Actual. Claude ne reçoit ni numéro de compte ni solde.

## Points ouverts

- Coût du mode restreint d'Enable Banking (non public) et couverture de toutes les banques d'Alex : à confirmer à l'inscription.
- Alerte sur la hausse d'un abonnement, objectifs d'épargne affichés dans SYLAS, rapprochement facture ↔ transaction : lots suivants.
- Note de frais en PDF, vérification « se payer en premier », outils finances de l'assistant : hors de ce lot ([LOT-04](../lots/LOT-04.md)).

## Contrat du module

Détail technique : [src/domains/finances/README.md](../../src/domains/finances/README.md).

- **Tables** (migration 0017) : `finance_budgets`, `finance_accounts`, `finance_categories`, `finance_transactions`, `finance_category_outbox`, `finance_budget_months`, `finance_settings`.
- **Événements émis** : `finance.category_queued` (raison `retry` : écriture en échec relancée, plan unique 22), `finance.category_pushed`, `finance.category_conflicted`, `finance.category_failed`, `finance.suggestion_made`, `finance.bank_sync_requested`, `finance.advance_marked`, plus `item.*` et `connector.sync_*`.
- **Événements écoutés** : aucun.
- **Écrans** : `/finances`, `/finances/transactions`, `/finances/transactions/[id]`, `/finances/revue`, `/finances/biens`, `/finances/biens/[id]`, `/finances/biens/[id]/problemes/[issueId]`, Réglages › Finances, panneau « Finances » du cockpit.
- **Routes** : `/api/finances/actual` (+ `/essai`, `/mot-de-passe`), `/api/finances/budgets/[id]`, `/api/finances/comptes`, `/api/finances/reglages`, `/api/finances/transactions/[id]/categorie`, `/proposition`, `/annuler`, `/avance` ; `/api/finances/propositions` (« Tout valider » le lot montré) et `/api/finances/ecritures` (relancer les écritures en échec), plan unique 22.
- **Routes des biens** : `/api/finances/biens`, `/api/finances/biens/[id]` (+ `/baux`, `/charges`, `/prets`, `/problemes`, `/mouvements`, `/regles`), `/api/finances/baux/[id]`, `/api/finances/charges-biens/[id]`, `/api/finances/prets-biens/[id]`, `/api/finances/problemes-biens/[id]`, `/api/finances/mouvements-biens/[id]`, `/api/finances/regles-biens/[id]`.
- **Connecteurs** : `src/connectors/actual-budget.ts`, `actual/api.ts`, `actual/server.ts`, `finance-accounts.ts`.
- **Déploiement** : profil Docker `finances` (`actual`), Caddy `:8020`, `tmpfs` du worker, sauvegarde de `data/actual`, `restore-actual.sh`.
- **Tests** : `tests/unit/finances.test.ts`, `tests/integration/finances.integration.ts` et `finances-review.integration.ts` (faux Actual, fausse API Claude), `tests/integration/actual.integration.ts` (vrai serveur et vraie bibliothèque d'Actual), parcours E2E « lot-4 », sauvegarde et test de restauration d'Actual en CI.
- **Recette** : [VERIFICATION-04.md](../recette/VERIFICATION-04.md).
