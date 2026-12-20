# `business/` — fenêtres des projets (lot 14B)

Ce que la page Aujourd'hui montre quand on ouvre un projet (Tigerstorm, Prêt, Parasport Manager…) et qui n'existait nulle part ailleurs dans SYLAS. Pas un module à interrupteur : les fenêtres lisent le contexte du projet, ses tâches, ses applications du méga hub, et ces quelques tables.

## Tables (`db/migrations/0035_fenetres_des_projets.sql`)

| Table                  | Contenu                                                                                                         |
| ---------------------- | --------------------------------------------------------------------------------------------------------------- |
| `allowance_caps`       | Plafonds annuels (et journaliers) des défraiements, par année et par régime ; 2026 posé par la migration        |
| `allowances`           | Une journée défrayée par régime et par jour (coach volontaire, volontaire, travailleur social)                  |
| `project_funding`      | Sponsors et subsides d'un projet : montant, versement ou prochaine démarche, conditions, contact du CRM         |
| `income_payouts`       | Versements d'une société à Alex : droits d'auteur, dividendes, autre ; brut et précompte retenu                 |
| `project_settings`     | Plan unique 28 : statut d'un projet (actif, en attente, archivé) et son étoile ; la casquette n'est pas touchée |
| `hub_metric_snapshots` | Une valeur par indicateur du méga hub et par jour, écrite à chaque synchronisation (`hub/sync.ts`)              |

Ces lignes ne sont pas des éléments (`items`) : ce sont des écritures, comme les coûts fixes du budget (lot 13). Un sponsor désigne sa fiche de contact par `contact_item_id`.

## Fonctions

- `format.ts` (pur) : `allowanceProgress` (total, reste, journées encore possibles, date du plafond au rythme observé), `crossedThreshold` (80 % puis 95 %), `payoutsOfYear`, `metricChange`, `sparkline`.
- `business.ts` : lecture et écriture des tables ; `createAllowance` envoie une alerte au passage de chaque seuil, une seule fois par année et par régime.
- `tax-notes.ts` : repères fiscaux belges datés (droits d'auteur, dividendes, réserve de liquidation). Des repères à voir avec un comptable, pas un calcul d'impôt.

## Événements et audit

`business.allowance_cap_saved`, `business.allowance_changed`, `business.funding_changed`, `business.payout_changed` : la nature de ce qui a changé (créé, modifié, retiré ; régime ou genre), jamais un montant ni un nom. Les mêmes actions vont au journal d'audit.

## Écrans

`/projets/[id]` (page entière, ou fenêtre par-dessus Aujourd'hui grâce à `@modal`), rendu par `src/components/business/project-window.tsx` à partir de `src/server/project-window.ts`. Routes : `/api/business/allowances`, `/allowance-caps`, `/funding`, `/payouts`.

## Limites

- Les plafonds changent chaque 1er janvier : la fenêtre demande celui de l'année quand il manque, rien ne le devine.
- Les finances du club (revenus, dépenses de la saison) attendent qu'un budget Actual soit relié à son contexte.
- La part des droits d'auteur dans les revenus (30 % au plus) n'est pas calculée : SYLAS ne connaît pas les autres revenus d'Alex.

## Pilotage des projets (plan unique 28)

`projects.ts` : `setProjectSettings` (action `business.project.settings`, route `PATCH /api/projets/<casquette>`), `getProjectSettings`, `projectPilotage` (statut, étoile, prochain rendez-vous à 90 jours, qui on attend, mails à traiter, documents, personnes du carnet, dernière activité — **quatre requêtes** quel que soit le nombre de projets), `nextActionOf`, `waitingOf`. `project-arrange.ts` (sans base, importable par le navigateur) : statuts, filtres (`actifs`, `en-attente`, `archives`, `favoris`, `tous`), tris (`echeance`, `activite`) et `arrangeProjects` (favoris d'abord). Événement `project.settings_changed` (statut et étoile, jamais le nom). Rien n'est accordé au rôle des proches.

## Cartes des projets (plan unique 29)

`project-card.ts` (sans base, importable par le navigateur) : `PROJECT_FEATURES` (défraiements et financements pour Tigerstorm, versements pour Prêt — la fenêtre et la carte les lisent), `comparableChange` (écart d'un indicateur sur 7 jours, 1 mois, 1 an, **seulement si la série couvre le début de la période**, à 10 % près), `changeSince` et `sinceVisitParts` (résumé depuis la dernière visite), `projectActions` (deux actions selon le projet et les modules allumés), `parseWindowAction` (`?action=` de la fenêtre). `projects.ts` : `markProjectSeen` (action `business.project.seen`, route `POST /api/projets/<casquette>/vu`, colonne `project_settings.seen_at`, migration `202612191936_projets_derniere_visite` ; une réouverture dans les cinq minutes ne compte pas ; événement `project.seen` sans contenu, interdit aux agents), et `projectPilotage` compte, dans sa requête existante, les mails arrivés, tâches ajoutées et tâches faites depuis.

## Fenêtre commune d'un projet (plan unique 30)

`project-profile.ts` (sans base) : `projectProfileLabel` (« Club », « Société », ou rien), `todoState` (état d'une ligne, en mots), `todoOrder`, `profileLinks` (liens d'en-tête selon le profil et les modules ; l'adresse d'une application n'est un lien que si elle est en `https://`). `src/server/project-window.ts` assemble la fenêtre : lignes à faire (tâches ouvertes et en attente, entrées du méga hub), quatre indicateurs (`indicators` : ceux de l'application, puis tâches ouvertes, en retard, mails à traiter, documents). Écart des indicateurs : `comparableChange`, comme sur les cartes.

## Tigerstorm : club et défraiements (plan unique 31)

`club.ts` (sans base) : `seasonOf` (saison sportive de septembre à août — les défraiements, eux, suivent l'année civile), `clubFigures` (indicateurs `club.*` d'une application allumée, celle de la casquette d'abord ; voir le contrat SYLAS), `rankingLabel`, `isMatch`. `format.ts` : seuils par plafond (`capThresholds`, `warnRatio`/`criticalRatio`, 0,8 et 0,95 par défaut), projection seulement fiable (`PROJECTION_MIN_DAYS`, `PROJECTION_MIN_ELAPSED`), `crossedThreshold` avec les seuils du plafond. `business.ts` : `saveAllowanceCap` garde les seuils quand on ne les donne pas. `projects.ts` : description d'un projet dans `project_settings.description` (migration `202612192106_tigerstorm_club_defraiements`).

## Finances du club (plan unique 32)

`club-ledger.ts` (sans base) : promis, accordé, encaissé (`fundingFigures`), tranches reçues ou attendues (`installmentStates`), saison (`inSeason`, `spansSeasons`, `seasonFunding`), ancienneté (`seniority`). `club-finance.ts` : compte du club = budgets d'Actual rangés sous la casquette ; `clubFinance` (revenus, dépenses, origines de la saison, financements avec tranches et versements, rentrées à rapprocher), `addInstallment` / `removeInstallment`, `linkReceipt` / `unlinkReceipt` (actions `business.funding.installment.*` et `business.funding.receipt.*`). Tables `project_funding_installments` et `project_funding_receipts` (clé = la transaction : pas de doublon), colonnes `stage`, `report_on`, `renewal_on` de `project_funding` (migration `202612192140_finances_du_club`).

## Activité d'une application vendue (plan unique 33)

`app-activity-rules.ts` (sans base) : clés d'indicateurs de Prêt (`APP_METRIC_KEYS`), sorte de revenu par catégorie (`revenueKind`), trimestres dont le total est la somme des segments (`quarterBars`), écart sur la même période de l'année d'avant (`yearToDateChange`), demandes d'aide (`supportStats`), domaine (`domainOf`). `app-activity.ts` : `companyRevenue` (budget d'Actual rangé sous la casquette, rentrées hors virements), `supportRequests` (méga hub), `repoSummary` (ce que le connecteur GitHub a lu ; lecture seule). Le dépôt suivi est `project_settings.github_repo` (migration `202612192338_pret_activite`). L'assemblage pour la fenêtre est dans `src/server/project-activity.ts`.

## Revenus personnels (plan unique 34)

`tax-notes.ts` (sans base) : repères fiscaux datés et sourcés (`TAX_PARAMS`, `paramsOf`, `paramOn`) ; une valeur n'entre dans un calcul qu'une fois validée par Alex pour cette année et cette valeur exacte (`validationOf`, `validationKey`). `format.ts` : `payoutsOfYear` (brut, retenu, net ; net null si un précompte manque), `payoutYears`, `receiptGap`. `personal-income.ts` : `updatePayout`, `linkPayoutReceipt` / `unlinkPayoutReceipt` (compte personnel = budgets d'Actual de la casquette Perso, jamais celui de la société), `setTaxValidation` (la valeur validée vient du relevé, jamais de la requête), `personalIncome`. Tables `income_payout_receipts` et `tax_parameter_validations` (migration `202612200844_pret_revenus_personnels`). L'assemblage par exercice est dans `src/server/project-payouts.ts`.
