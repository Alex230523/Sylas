# Lot 04 — Finances

- **Branche** : `lot-04-finances` (partie de `lot-03-crm-sante-documents` : la pull request se fusionne **après** celle du lot 03)
- **Livré le** : 3 décembre 2026, pour recette
- **Module** : Finances (difficulté 4/5, urgence 3/5)
- **Plan directeur** : « Actual Budget retenu (un budget par entité), SYLAS lit Actual via `@actual-app/api` ; synchro Enable Banking, import CSV/QIF/OFX/QFX/CAMT en secours. Les transactions arrivent seules, l'IA les classe, Alex valide en un quart d'heure par semaine. »
- **Choix d'Alex au démarrage** : banques par **Enable Banking dans Actual** (mode restreint, fichiers en secours) ; budgets **Perso, Tigerstorm et Prêt** (pas Volte) ; le Finance Tracker de Notion **n'est pas importé** ; classement **« auto si Claude est sûr »** (les cas très sûrs sont classés seuls et annulables, le reste attend son clic).

## Périmètre livré

| Fonction                                                                                          | Où dans le code                                                                                                           | Où dans l'interface                                      |
| ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| Actual Budget sur le NAS (profil `finances`, Caddy `:8020`, sauvegarde et restauration)           | `deploy/compose.yaml`, `deploy/Caddyfile`, `deploy/backup/backup.sh`, `restore-test.sh`, `restore-actual.sh`              | `https://<domaine>:8020`                                 |
| Branchement : mot de passe essayé, budgets choisis avec leur entité                               | `src/connectors/actual/server.ts`, `src/connectors/finance-accounts.ts`                                                   | Réglages › Finances                                      |
| Lecture d'un budget (comptes, catégories, transactions, budget du mois), un connecteur par budget | `src/connectors/actual-budget.ts`, `actual/api.ts`, `src/domains/finances/sync.ts`                                        | `/finances`, centre des connecteurs                      |
| Catégories écrites dans Actual (boîte d'envoi, conflits), synchro bancaire toutes les 8 h         | `src/domains/finances/categories.ts`                                                                                      | Fiche d'une transaction, `/finances/transactions`        |
| Classement par Claude, « auto si sûr », annulable                                                 | `src/domains/finances/classify.ts`, `src/ai/prompts/finance-category.ts`, tâche `finance-classify` de `scripts/worker.ts` | « À classer », vue « Classées seules par Claude », revue |
| Patrimoine net (12 mois), dépassements du mois, paiements réguliers, revue du mois                | `src/domains/finances/overview.ts`, `subscriptions.ts`, `src/components/finances/net-worth-chart.tsx`                     | `/finances`, `/finances/revue`                           |
| Avances faites pour une entité → tâche « Se faire rembourser »                                    | `src/domains/finances/advances.ts`                                                                                        | Fiche d'une transaction                                  |
| Consentements bancaires, revue mensuelle, rappels fiscaux belges                                  | `src/automations/finance-reminders.ts`, `src/domains/finances/fiscal.ts`                                                  | Tâches, centre d'automatisations                         |
| Réglages du classement (seuil, plafond), de la synchro bancaire, dates des accès bancaires        | `src/domains/finances/settings.ts`, `src/connectors/finance-accounts.ts`                                                  | Réglages › Finances                                      |
| Cockpit, navigation, recherche ⌘K                                                                 | `src/app/(owner)/page.tsx`, `src/components/shell/*`, `src/app/(owner)/elements/[id]/page.tsx`                            | `/`, menu « Finances »                                   |

## Décisions prises dans ce lot

- [ADR 0026](../decisions/0026-finances-actual-budget.md) — Actual Budget tient les comptes ; un connecteur par budget ; le web n'utilise que l'API HTTP du serveur, le worker seul la bibliothèque (copie de travail en mémoire) ; SYLAS n'écrit que la catégorie d'une transaction (Actual gagne en cas de conflit) et demande la synchro bancaire toutes les 8 heures ; patrimoine calculé ; même version pour le serveur et la bibliothèque.
- [ADR 0027](../decisions/0027-classement-par-claude.md) — Classement par Claude Haiku : appliqué seul si confiance ≥ 0,9 et montant ≤ 500 €, proposé sinon, rien sous 0,5 ; contenu bancaire non fiable ; habitudes d'Alex jointes ; annulable.
- Nouvel usage de l'IA « Classement des transactions » (Haiku), visible dans Réglages › IA.
- Les adresses proposées pour Paperless et Actual remplacent le port de SYLAS au lieu d'en ajouter un second (corrige aussi Réglages › Documents quand `SYLAS_URL` porte un port).

## Modèle de données

- **0017_finances** : `finance_budgets`, `finance_accounts`, `finance_categories`, `finance_transactions`, `finance_category_outbox`, `finance_budget_months`, `finance_settings`.
- Nouveaux événements : `finance.category_queued`, `finance.category_pushed`, `finance.category_conflicted`, `finance.category_failed`, `finance.suggestion_made`, `finance.bank_sync_requested`, `finance.advance_marked` ; nouvelles actions d'audit : `finances.budget_followed`, `budget_updated`, `password_updated`, `consent_updated`, `settings_changed`, `advance_marked`.

Détail par table : [ARCHITECTURE.md](../ARCHITECTURE.md#modèle-de-données-lot-04) et [src/domains/finances/README.md](../../src/domains/finances/README.md).

## Nouvelles dépendances

- `@actual-app/api` **26.11.0** (version exacte) : la seule façon de lire et d'écrire un budget d'Actual ; chargée à la demande, dans le worker seulement (`serverExternalPackages`).
- Les images Docker installent leurs dépendances **sans scripts** (`npm ci --ignore-scripts`), puis relancent celui d'esbuild : `better-sqlite3` (bibliothèque d'Actual) apporte ses binaires précompilés, mais `npm ci`, qui ne lit que le verrou, lancerait sa compilation (node-gyp, sans Python dans l'image).
- `@actual-app/sync-server` **26.11.0**, en développement seulement : le vrai serveur d'Actual pour `tests/integration/actual.integration.ts`. `npm audit` y signale 3 vulnérabilités modérées (`minimatch` par `migrate`), absentes de ce qui part en production (`npm audit --omit=dev` : 0).

## Mise à jour sur le NAS

Dans le dossier `deploy/` du NAS, après la fusion (lot 03 d'abord) et `git pull` :

1. `docker compose build` (images du lot 4 : `web`, `worker`, et `backup`, qui gagne `sqlite3` et `restore-actual.sh`).
2. `docker compose up -d` (migration 0017). Aucun nouveau secret.
3. Installer Actual Budget, relier les banques et brancher SYLAS : [installer-actual-budget.md](../runbooks/installer-actual-budget.md). Puis `COMPOSE_PROFILES=documents,finances` dans `.env`.
4. Réglages › Finances : noter la date de chaque accès bancaire ; vérifier le seuil et le plafond du classement.

## Ce qui n'est volontairement pas dans ce lot

- **Note de frais en PDF** (avances à une ASBL) : la tâche « Se faire rembourser » et le lien vers la transaction couvrent le suivi ; le document viendra avec un besoin réel de format.
- **Vérification « se payer en premier »** (épargne versée en début de mois) : à définir avec Alex (montant, compte, jour).
- **Import du Finance Tracker de Notion** : refusé par Alex.
- **Outils finances de l'assistant** (« combien ai-je dépensé en courses ? ») : changer le prompt de l'assistant demande sa propre évaluation ; `/finances/transactions` filtre par mois, compte et texte.
- **Budget Volte** : pas demandé ; un budget de plus se suit en deux clics (Réglages › Finances).
- **Alerte sur la hausse d'un abonnement**, objectifs d'épargne dans SYLAS, rapprochement facture ↔ transaction : lots suivants.

## Limites connues

- SYLAS n'écrit que la catégorie : montant, note, ventilation, règles et rapprochement se font dans Actual.
- La date d'un accès bancaire est notée à la main (Actual ne la donne pas) ; sans elle, pas de rappel 14 jours avant (le rappel « relier à nouveau » marche quand même, dès qu'Actual le signale).
- Le budget du mois n'est gardé que pour le mois en cours et le précédent ; plus loin, voir Actual.
- Les rappels fiscaux connaissent la date limite de 2027 (déclaration en ligne : 15 juillet) et les plafonds d'épargne-pension de 2026 ; pour une autre année, la tâche dit de vérifier dans MyMinfin. À compléter chaque année dans `src/domains/finances/fiscal.ts`.
- Le coût du mode restreint d'Enable Banking n'est pas public.

## Recette

Liste complète : [VERIFICATION-04.md](../recette/VERIFICATION-04.md).
