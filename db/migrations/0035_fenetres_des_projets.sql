-- Lot 14B (suite) : fenêtres des projets. Ce que la page Aujourd'hui ne
-- pouvait pas encore montrer faute de données : les défraiements d'Alex et
-- leurs plafonds, les sponsors et subsides d'un club, les versements qu'une
-- société lui fait, et l'historique des indicateurs du méga hub.

-- Plafonds légaux des défraiements, par année : la loi les indexe chaque
-- 1er janvier, Alex met la nouvelle ligne à jour (Réglages › Projets).
CREATE TABLE allowance_caps (
  year integer NOT NULL CHECK (year BETWEEN 2020 AND 2100),
  kind text NOT NULL CHECK (kind IN ('volunteer_coach', 'volunteer', 'social_worker')),
  yearly_cap_eur numeric(10, 2) NOT NULL CHECK (yearly_cap_eur > 0),
  -- Plafond par jour (volontariat) ; vide quand le régime n'en a pas.
  daily_cap_eur numeric(8, 2) CHECK (daily_cap_eur IS NULL OR daily_cap_eur > 0),
  source text NOT NULL CHECK (length(trim(source)) BETWEEN 1 AND 200),
  PRIMARY KEY (year, kind)
);

-- Montants 2026 : arrêté d'indexation du volontariat (SPF Sécurité sociale) ;
-- le plafond majoré vaut pour les volontaires du sport (entraîneurs, arbitres…).
-- Le maximum du travailleur social est celui donné par Alex.
INSERT INTO allowance_caps (year, kind, yearly_cap_eur, daily_cap_eur, source) VALUES
  (2026, 'volunteer_coach', 3233.91, 44.02, 'Volontariat 2026, plafond majoré (sport)'),
  (2026, 'volunteer', 1760.83, 44.02, 'Volontariat 2026, plafond ordinaire'),
  (2026, 'social_worker', 7000.00, NULL, 'Maximum annuel indiqué par Alex');

-- Une journée défrayée. Une seule par régime et par jour : le plafond
-- journalier du volontariat se compte ainsi.
CREATE TABLE allowances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('volunteer_coach', 'volunteer', 'social_worker')),
  day date NOT NULL,
  amount_eur numeric(8, 2) NOT NULL CHECK (amount_eur > 0 AND amount_eur <= 1000),
  context_id text REFERENCES contexts (id) ON DELETE SET NULL,
  note text CHECK (note IS NULL OR length(note) <= 200),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (kind, day)
);
CREATE INDEX allowances_day ON allowances (day);

-- Sponsors et subsides d'un projet (Tigerstorm d'abord). Le détail (conditions,
-- contrat, contact) ne s'affiche qu'au clic : la liste reste courte.
CREATE TABLE project_funding (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  context_id text NOT NULL REFERENCES contexts (id),
  kind text NOT NULL CHECK (kind IN ('sponsor', 'subsidy')),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 120),
  amount_eur numeric(10, 2) NOT NULL CHECK (amount_eur >= 0 AND amount_eur <= 10000000),
  -- Un sponsor donne souvent « par an » ; un subside est un montant accordé.
  per_year boolean NOT NULL DEFAULT false,
  -- Sponsor : quand il verse (« mars et septembre »).
  payment text CHECK (payment IS NULL OR length(payment) <= 120),
  -- Subside : la prochaine démarche (« rapport », « nouvelle demande ») et sa date.
  next_step text CHECK (next_step IS NULL OR length(next_step) <= 200),
  next_on date,
  since date,
  ends_on date,
  conditions text CHECK (conditions IS NULL OR length(conditions) <= 1000),
  notes text CHECK (notes IS NULL OR length(notes) <= 2000),
  contact_item_id uuid REFERENCES items (id) ON DELETE SET NULL,
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX project_funding_context ON project_funding (context_id, kind) WHERE archived_at IS NULL;
CREATE TRIGGER project_funding_updated_at BEFORE UPDATE ON project_funding
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Ce qu'une société verse à Alex (Prêt : droits d'auteur, dividendes).
-- Des versements ponctuels : on les compte par année, pas par mois.
CREATE TABLE income_payouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  context_id text NOT NULL REFERENCES contexts (id),
  kind text NOT NULL CHECK (kind IN ('royalties', 'dividend', 'other')),
  paid_on date NOT NULL,
  gross_eur numeric(10, 2) NOT NULL CHECK (gross_eur > 0 AND gross_eur <= 10000000),
  -- Précompte retenu à la source (0,15 pour 15 %).
  withholding_rate numeric(4, 3) NOT NULL CHECK (withholding_rate >= 0 AND withholding_rate <= 1),
  note text CHECK (note IS NULL OR length(note) <= 200),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX income_payouts_context ON income_payouts (context_id, paid_on);

-- Une valeur par indicateur et par jour, gardée à chaque synchronisation du
-- méga hub : l'évolution sur 7 jours, un mois, un an se lit ici.
CREATE TABLE hub_metric_snapshots (
  connector_id text NOT NULL REFERENCES connectors (id) ON DELETE CASCADE,
  key text NOT NULL CHECK (key ~ '^[a-z0-9_.-]{1,60}$'),
  day date NOT NULL,
  value numeric NOT NULL,
  PRIMARY KEY (connector_id, key, day)
);
