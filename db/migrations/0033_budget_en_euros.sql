-- 0033_budget_en_euros.sql
-- Lot 13 (Masterplan 2.0) : un budget de SYLAS en euros, plafond strict, IA
-- comprise ; les coûts fixes (hébergement, stockage…) ; les prix des modèles
-- en base plutôt que dans le code ; une réservation du budget avant chaque
-- appel à l'IA, pour que deux appels simultanés ne dépassent jamais le plafond.
--
-- ai_settings.monthly_budget_usd n'est plus lu : il reste pour pouvoir revenir
-- en arrière (lot 13, « retour arrière »).

CREATE TABLE budget_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  -- Plafond strict de ce que SYLAS coûte par mois civil, TTC, IA comprise.
  monthly_cap_eur numeric(8, 2) NOT NULL DEFAULT 10 CHECK (monthly_cap_eur BETWEEN 0 AND 1000),
  -- Part de l'IA. La passerelle retient le plus petit de ce plafond et de ce
  -- qui reste du plafond global une fois les coûts fixes payés.
  ai_cap_eur numeric(8, 2) NOT NULL DEFAULT 2.5 CHECK (ai_cap_eur BETWEEN 0 AND 1000),
  -- Euros pour un dollar. 1 par défaut, par prudence : le dollar vaut d'habitude
  -- un peu moins d'un euro, donc la dépense est plutôt surestimée.
  usd_eur_rate numeric(8, 4) NOT NULL DEFAULT 1 CHECK (usd_eur_rate > 0 AND usd_eur_rate <= 10),
  -- TVA comptée sur la facture de l'IA (21 % en Belgique) ; 0 si la facture n'en porte pas.
  ai_vat_rate numeric(5, 4) NOT NULL DEFAULT 0.21 CHECK (ai_vat_rate BETWEEN 0 AND 1),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO budget_settings DEFAULT VALUES;
CREATE TRIGGER budget_settings_updated_at BEFORE UPDATE ON budget_settings
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Coûts récurrents hors IA : serveur, stockage, nom de domaine, abonnements.
CREATE TABLE budget_fixed_costs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  label text NOT NULL CHECK (length(trim(label)) BETWEEN 1 AND 80),
  kind text NOT NULL CHECK (kind IN ('hosting', 'storage', 'domain', 'subscription', 'other')),
  -- Montant par mois, TTC (un coût annuel se divise par 12).
  monthly_eur numeric(8, 2) NOT NULL CHECK (monthly_eur BETWEEN 0 AND 1000),
  -- Un coût suspendu (service coupé) reste dans la liste sans compter.
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER budget_fixed_costs_updated_at BEFORE UPDATE ON budget_fixed_costs
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Grille de prix des modèles (dollars US par million de jetons). Une ligne
-- absente retombe sur la grille du code (src/ai/models.ts).
CREATE TABLE ai_model_prices (
  model text PRIMARY KEY CHECK (model ~ '^[a-z0-9.-]+$' AND length(model) <= 80),
  input_usd numeric(10, 4) NOT NULL CHECK (input_usd >= 0),
  output_usd numeric(10, 4) NOT NULL CHECK (output_usd >= 0),
  cache_write_usd numeric(10, 4) NOT NULL CHECK (cache_write_usd >= 0),
  cache_read_usd numeric(10, 4) NOT NULL CHECK (cache_read_usd >= 0),
  -- Au-delà de long_above jetons d'entrée (cache compris), la grille « long » s'applique (Haiku 5.5).
  long_above integer CHECK (long_above IS NULL OR long_above > 0),
  long_input_usd numeric(10, 4) CHECK (long_input_usd IS NULL OR long_input_usd >= 0),
  long_output_usd numeric(10, 4) CHECK (long_output_usd IS NULL OR long_output_usd >= 0),
  long_cache_write_usd numeric(10, 4) CHECK (long_cache_write_usd IS NULL OR long_cache_write_usd >= 0),
  long_cache_read_usd numeric(10, 4) CHECK (long_cache_read_usd IS NULL OR long_cache_read_usd >= 0),
  -- Jour où les prix ont été relevés sur la page officielle du fournisseur.
  checked_on date NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (long_above IS NULL AND long_input_usd IS NULL AND long_output_usd IS NULL AND long_cache_write_usd IS NULL AND long_cache_read_usd IS NULL)
    OR (long_above IS NOT NULL AND long_input_usd IS NOT NULL AND long_output_usd IS NOT NULL AND long_cache_write_usd IS NOT NULL AND long_cache_read_usd IS NOT NULL)
  )
);
CREATE TRIGGER ai_model_prices_updated_at BEFORE UPDATE ON ai_model_prices
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Prix publics d'Anthropic relevés le 15 décembre 2026
-- (https://platform.claude.com/docs/en/about-claude/pricing).
INSERT INTO ai_model_prices
  (model, input_usd, output_usd, cache_write_usd, cache_read_usd,
   long_above, long_input_usd, long_output_usd, long_cache_write_usd, long_cache_read_usd, checked_on)
VALUES
  ('claude-haiku-5-5', 0.10, 0.50, 0.125, 0.01, 100000, 0.50, 2.50, 0.625, 0.05, '2026-12-15'),
  ('claude-sonnet-5-5', 2, 10, 2.5, 0.10, NULL, NULL, NULL, NULL, NULL, '2026-12-15'),
  ('claude-opus-5-5', 4, 20, 5, 0.20, NULL, NULL, NULL, NULL, NULL, '2026-12-15');

-- Coût de chaque appel en euros, figé au moment de l'appel (taux et TVA du
-- jour) : changer le taux plus tard ne réécrit pas l'historique.
ALTER TABLE ai_calls ADD COLUMN cost_eur numeric(12, 6) NOT NULL DEFAULT 0 CHECK (cost_eur >= 0);
-- Appels d'avant ce lot : comptés aux réglages par défaut (1 € le dollar, TVA de 21 %).
UPDATE ai_calls SET cost_eur = round(cost_usd * 1.21, 6);

-- Réservations en cours : le pire coût d'un appel est retenu sous verrou avant
-- l'appel, puis remplacé par son coût réel dans ai_calls. Une réservation de
-- plus de 15 minutes (processus tombé en plein appel) ne compte plus.
CREATE TABLE ai_budget_reservations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  purpose text NOT NULL CHECK (purpose ~ '^[a-z0-9-]+$'),
  amount_eur numeric(12, 6) NOT NULL CHECK (amount_eur >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ai_budget_reservations_created ON ai_budget_reservations (created_at);
