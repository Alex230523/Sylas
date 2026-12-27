# `src/domains/finances` — module Finances (lot 4)

Actual Budget tient les comptes ; SYLAS en garde une copie lisible (comptes, catégories, transactions, budget du mois), classe ce qui attend une catégorie (Claude, « auto si sûr »), montre le patrimoine, les dépassements et la revue du mois, et prévient avant la fin d'un accès bancaire. Cahier des charges : [docs/cahier-des-charges/finances.md](../../../docs/cahier-des-charges/finances.md). Décisions : [ADR 0026](../../../docs/decisions/0026-finances-actual-budget.md) (Actual), [ADR 0027](../../../docs/decisions/0027-classement-par-claude.md) (classement).

TypeScript pur comme tout le cœur (ADR 0002). Le module parle à Actual à travers une interface (`ActualRemote`, `remote.ts`) ; l'adaptateur sur la bibliothèque `@actual-app/api` est `src/connectors/actual/api.ts` (worker seulement), l'API HTTP du serveur pour le branchement est `src/connectors/actual/server.ts`, le connecteur `src/connectors/actual-budget.ts`, le branchement et les réglages des budgets `src/connectors/finance-accounts.ts`.

Montants en **centimes** (entiers), comme Actual : une dépense est négative, une rentrée positive.

## Fichiers

| Fichier                    | Rôle                                                                                                                                                                                                                                                                           | Pur ? |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----- |
| `remote.ts`                | Interface `ActualRemote` / `ActualBudgetSession` (ce que SYLAS demande à un budget), types lus, erreurs (mot de passe refusé, budget disparu)                                                                                                                                  | oui   |
| `format.ts`                | Montants (`formatCents`, signe moins typographique), saisie à la belge, mois, titre d'une transaction, fin d'un consentement, états de la synchro bancaire ; sans Node : sert aux écrans                                                                                       | oui   |
| `fingerprint.ts`           | Empreinte des champs lus (une transaction inchangée n'est pas réécrite)                                                                                                                                                                                                        | oui   |
| `subscriptions.ts`         | Abonnements détectés : mensuels (≥ 3 paiements, 26 à 35 jours) ou annuels, montant stable à 15 % près, encore en cours                                                                                                                                                         | oui   |
| `fiscal.ts`                | Rappels fiscaux belges : fenêtres dans l'année, dates limites et plafonds connus (avec source et date de vérification)                                                                                                                                                         | oui   |
| `sync.ts`                  | `pullBudget` : lecture d'un budget (comptes, catégories, transactions par tranches de 500, budget du mois), éléments `transaction`, archivage de ce qui disparaît                                                                                                              | non   |
| `categories.ts`            | Catégorie choisie (Alex, Claude, annulation), boîte d'envoi, `pushBudget` (écriture dans Actual après relecture, conflits, essais), synchro bancaire demandée                                                                                                                  | non   |
| `proposals.ts`             | Plan unique 22 : le lot de catégories proposées par Claude (sûres, à regarder, catégories, coût des appels), « Tout valider » le seul lot montré (un échec n'emporte que lui), relance des seules écritures vers Actual en échec                                               | non   |
| `classify.ts`              | `classifyPending` : classement par Claude, décision de SYLAS (appliquer, proposer, rien), habitudes par bénéficiaire, essais                                                                                                                                                   | non   |
| `consents.ts`              | Comptes reliés à une banque et fin de leur accès (pour la règle « Consentements bancaires »), rappel noté                                                                                                                                                                      | non   |
| `advances.ts`              | `markAdvance` : avance faite pour une entité → tâche « Se faire rembourser » dans son contexte                                                                                                                                                                                 | non   |
| `overview.ts`              | Lectures des écrans : budgets, comptes, catégories, transactions filtrées, fiche, budget du mois, historique du budget (douze mois), patrimoine net, abonnements, revue du mois                                                                                                | non   |
| `month-flow.ts`            | Le mois en un coup d'œil (entrées, sorties, catégories) ; plan unique 26 : par périmètre, toutes les catégories, jusqu'à une date ; mois par mois (`monthlyFlows`, « pas de données » pour un mois vide)                                                                       | non   |
| `projection.ts`            | Plan unique 25 : prévision d'un périmètre (passé du mois, reste à venir, fin de mois, 30 jours glissants), dédoublonnage des abonnements, cartes des deux écrans (ordre M1 et M7, réel / prévu / mixte), trois mois prévus et solde jour par jour (plan unique 26) ; sans Node | oui   |
| `forecast.ts`              | Plan unique 25 : lit soldes, mouvements d'Actual, factures reçues par mail et abonnements détectés, par casquette de budget ; sources et date de synchro, panne partielle                                                                                                      | non   |
| `today.ts`                 | Plan unique 27 : le bloc Finances d'Aujourd'hui, un par périmètre (cartes M1, catégories, cinq mouvements à venir, accès bancaire à renouveler, à classer), à partir de `forecast.ts` et `month-flow.ts` ; aucun calcul propre                                                 | non   |
| `settings.ts`              | Réglages (classement par Claude, seuil, plafond, intervalle de la synchro bancaire)                                                                                                                                                                                            | non   |
| `property-format.ts`       | Biens immobiliers (ADR 0068) : listes de choix, état d'un bail, charge ramenée à l'année, année d'un bien (loyers, charges, net, rendement), remarques, total des biens ; pur                                                                                                  |
| `properties.ts`            | Biens immobiliers : fiche (élément `property`), baux et contact qui loue (lien « Concerne » tenu à jour), charges récurrentes, documents reliés, lecture des écrans                                                                                                            |
| `property-loan.ts`         | Prêt d'un bien et simulateur d'achat (ADR 0069) : taux du mois, mensualité, capital restant dû, année avec prêt, simulation, valeur nette ; pur                                                                                                                                |
| `property-issue-format.ts` | Problèmes et travaux d'un bien (ADR 0070) : listes de choix, montant retenu, total d'une année ; pur                                                                                                                                                                           |
| `property-issues.ts`       | Problèmes d'un bien : élément `property_issue`, tâche liée (terminée quand le problème est réglé), artisan, documents reliés                                                                                                                                                   |

## Tables (migration 0017)

| Table                     | Contenu                                                                                                                                                                                                                                                                                                        |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `finance_budgets`         | Un budget suivi (= un connecteur `actual-budget`) : dernière synchro bancaire demandée et son échec, version du serveur d'Actual                                                                                                                                                                               |
| `finance_accounts`        | Comptes : nom, hors budget, fermé, solde, synchro bancaire (source, état, date), date du consentement donné à la banque et sa durée, fin déjà rappelée                                                                                                                                                         |
| `finance_categories`      | Catégories et leur groupe, revenu ou non, cachées, ordre d'Actual                                                                                                                                                                                                                                              |
| `finance_transactions`    | Une ligne catégorisable (simple, ou part d'une ventilation) par élément `transaction` : montant, date, bénéficiaire, libellé, note, catégorie et qui l'a posée, proposition de Claude, essais, avance                                                                                                          |
| `finance_category_outbox` | Catégories à écrire dans Actual : catégorie attendue (pour repérer un conflit), raison (Alex, Claude, annulation), état, essais                                                                                                                                                                                |
| `finance_budget_months`   | Budget par mois et par catégorie : prévu, dépensé (négatif), reste (report compris). Le mois en cours et le précédent sont relus à chaque passage ; les plus anciens gardent leur dernière lecture (la photo de fin de mois de l'historique). Les mois qui manquent parmi les douze derniers sont lus une fois |
| `finance_settings`        | Une ligne : `ai_classify`, `auto_classify`, `auto_min_confidence` (0,9), `auto_max_amount_cents` (50 000), `bank_sync_hours` (8)                                                                                                                                                                               |

### Biens immobiliers (migration `202612270017`, ADR 0068)

| Table              | Contenu                                                                                                                                                          |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `properties`       | Un bien par élément `property` : type, rôle d'Alex (propriétaire, locataire), état, « j'utilise ce logement », adresse, prix, frais, valeur, loyer attendu, part |
| `property_leases`  | Baux d'un bien : autre partie (fiche des Contacts ou nom), dates (début, terme, départ), loyer, charges, garantie, préavis, enregistrement, état des lieux       |
| `property_charges` | Charges récurrentes d'un bien : sorte, montant, rythme (mois, trimestre, an), refacturée ou non, dates                                                           |
| `property_loans`   | Prêts d'un bien (migration `202612271004`, ADR 0069) : capital, taux annuel, durée en mois, première mensualité                                                  |
| `property_issues`  | Problèmes et travaux d'un bien (migration `202612271127`, ADR 0070) : sorte, état, dates, devis, coût, qui paie, artisan, tâche                                  |

## Événements

- **Émis** : `finance.category_queued`, `finance.category_pushed`, `finance.category_conflicted` (raison), `finance.category_failed` (essais), `finance.suggestion_made` (proposée, appliquée, sans proposition), `finance.bank_sync_requested` (nouvelles transactions, échec), `finance.advance_marked` (contexte), plus `item.*` et `connector.sync_*`. Jamais un montant ni un bénéficiaire dans une charge utile.
- **Audit** : `finances.budget_followed`, `finances.budget_updated`, `finances.password_updated`, `finances.consent_updated`, `finances.settings_changed`, `finances.advance_marked`, `finances.property_removed` (type de bien seulement).
- **Biens immobiliers** : `finance.property_changed` (partie : bien, bail, charge, prêt ou problème ; action ; type de bien — jamais une adresse, un nom ni un montant).
- **Écoutés** : aucun. Les règles « Consentements bancaires », « Revue mensuelle des finances » et « Rappels fiscaux » sont dans `src/automations/finance-reminders.ts` ; elles passent par `consents.ts`, `reviewCounts` (`overview.ts`) et `fiscal.ts`.

## Parcours d'une transaction

1. Toutes les 8 heures, l'étape `push` du connecteur demande à Actual sa synchro bancaire (Enable Banking) ; Actual range les nouvelles transactions et applique ses règles.
2. La lecture suivante (`pullBudget`, toutes les 15 minutes) copie la transaction : élément `transaction` dans le contexte du budget.
3. Sans catégorie, elle passe par Claude (tâche `finance-classify` du worker) : appliquée seule si Claude est sûr et le montant sous le plafond, proposée sinon.
4. Une catégorie choisie dans SYLAS (ou posée par Claude) part en boîte d'envoi ; l'étape `push` relit Actual, écrit, synchronise. Si Alex l'a changée dans Actual entre-temps : conflit, Actual gagne.

## Limites

- SYLAS n'écrit que la catégorie : montant, date, note, comptes et règles se changent dans Actual.
- Le budget du mois n'est gardé que pour le mois en cours et le précédent.
- La date d'un consentement bancaire est notée par Alex (Actual ne la donne pas).
- La bibliothèque d'Actual et le serveur doivent avoir la même version (26.12.0).
- Biens immobiliers : les montants d'une année viennent de ce qu'Alex a noté (baux, charges), pas des transactions ; ni prêt, ni impôt, ni règle de droit (indexation, enregistrement) pour l'instant (ADR 0068).
- Prêt d'un bien : mensualité constante à taux fixe, estimée ; un prêt aussi présent dans Actual est compté deux fois dans le patrimoine net (ADR 0069).
