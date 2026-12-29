-- 202612291912_objectifs_finance.sql
-- Pourquoi cette migration : Objectifs réunis (ADR 0074), réponses d'Alex du
-- 29/12/2026 pour la finance : épargne visée, apport pour un achat,
-- patrimoine net cible, budget à tenir (ADR 0077). Un objectif de finance est
-- un élément (`items.kind = 'finance_goal'`). Où il en est se LIT : soldes
-- des comptes choisis, patrimoine net, budget du mois dans Actual ; à défaut,
-- un montant tenu à la main. Rien n'est recopié.
-- Aucun accord au rôle des proches : ces tables restent à Alex.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

CREATE TABLE finance_goals (
  item_id uuid PRIMARY KEY REFERENCES items (id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('savings', 'down_payment', 'net_worth', 'budget')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'achieved', 'abandoned')),
  starts_on date NOT NULL,
  target_on date,
  achieved_on date,
  -- Montant visé, en centimes. Budget : plafond du mois ; vide, le plafond est ce qui est budgété dans Actual.
  target_cents bigint CHECK (target_cents IS NULL OR target_cents > 0),
  -- Où en était le montant le jour où l'objectif a été fixé : le rythme se mesure depuis là.
  baseline_cents bigint NOT NULL DEFAULT 0,
  -- Montant tenu à la main ; ignoré dès qu'un compte est rattaché.
  manual_cents bigint CHECK (manual_cents IS NULL OR manual_cents >= 0),
  -- Apport : le bien « à l'étude » pour lequel on épargne.
  property_id uuid REFERENCES properties (item_id) ON DELETE SET NULL,
  CHECK (kind = 'budget' OR target_cents IS NOT NULL),
  CHECK (kind = 'down_payment' OR property_id IS NULL),
  CHECK ((status = 'achieved') = (achieved_on IS NOT NULL)),
  CHECK (target_on IS NULL OR target_on >= starts_on)
);
CREATE INDEX finance_goals_property ON finance_goals (property_id) WHERE property_id IS NOT NULL;

-- Les comptes dont le solde fait l'épargne ou l'apport.
CREATE TABLE finance_goal_accounts (
  goal_id uuid NOT NULL REFERENCES finance_goals (item_id) ON DELETE CASCADE,
  connector_id text NOT NULL,
  remote_id text NOT NULL,
  PRIMARY KEY (goal_id, connector_id, remote_id),
  FOREIGN KEY (connector_id, remote_id) REFERENCES finance_accounts (connector_id, remote_id) ON DELETE CASCADE
);
CREATE INDEX finance_goal_accounts_account ON finance_goal_accounts (connector_id, remote_id);
