# `business/` — fenêtres des projets (lot 14B)

Ce que la page Aujourd'hui montre quand on ouvre un projet (Tigerstorm, Prêt, Parasport Manager…) et qui n'existait nulle part ailleurs dans SYLAS. Pas un module à interrupteur : les fenêtres lisent le contexte du projet, ses tâches, ses applications du méga hub, et ces quelques tables.

## Tables (`db/migrations/0035_fenetres_des_projets.sql`)

| Table                  | Contenu                                                                                                  |
| ---------------------- | -------------------------------------------------------------------------------------------------------- |
| `allowance_caps`       | Plafonds annuels (et journaliers) des défraiements, par année et par régime ; 2026 posé par la migration |
| `allowances`           | Une journée défrayée par régime et par jour (coach volontaire, volontaire, travailleur social)           |
| `project_funding`      | Sponsors et subsides d'un projet : montant, versement ou prochaine démarche, conditions, contact du CRM  |
| `income_payouts`       | Versements d'une société à Alex : droits d'auteur, dividendes, autre ; brut et précompte retenu          |
| `hub_metric_snapshots` | Une valeur par indicateur du méga hub et par jour, écrite à chaque synchronisation (`hub/sync.ts`)       |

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
