-- 0047_ia_multifournisseur.sql
-- Pourquoi cette migration : lot 18, ADR 0048. La passerelle de l'IA parle à
-- plusieurs fournisseurs (Claude d'abord, Ollama en local). Ce qui part chez
-- un fournisseur se décide par catégorie de données, pas par le masquage ;
-- le modèle d'un usage se choisit en configuration (préféré et secours).
-- Sans route enregistrée, rien ne change : chaque usage garde son modèle Claude.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué.

-- Un fournisseur et les catégories de données qu'il peut recevoir.
-- « sante » n'existe pas ici : les données de santé ne partent chez aucun fournisseur (ADR 0024).
CREATE TABLE ai_providers (
  id text PRIMARY KEY CHECK (id IN ('anthropic', 'ollama')),
  enabled boolean NOT NULL DEFAULT false,
  categories text[] NOT NULL DEFAULT '{}' CHECK (categories <@ ARRAY['publique', 'personnelle', 'tiers', 'finances']),
  -- Adresse du serveur (Ollama) ; jamais de secret ici.
  base_url text CHECK (base_url IS NULL OR (base_url ~ '^https?://' AND length(base_url) <= 200)),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER ai_providers_updated_at BEFORE UPDATE ON ai_providers
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
-- Claude : ce qu'Alex a accepté depuis le lot 2 (ADR 0017). Ollama : tout, mais éteint tant qu'il n'est pas branché.
INSERT INTO ai_providers (id, enabled, categories) VALUES
  ('anthropic', true, ARRAY['publique', 'personnelle', 'tiers', 'finances']),
  ('ollama', false, ARRAY['publique', 'personnelle', 'tiers', 'finances']);

-- Route d'un usage : modèle préféré, modèle de secours. Absente : le modèle Claude du code.
CREATE TABLE ai_routes (
  purpose text PRIMARY KEY CHECK (purpose ~ '^[a-z0-9-]+$'),
  provider text NOT NULL REFERENCES ai_providers (id),
  model text NOT NULL CHECK (length(model) BETWEEN 1 AND 100),
  fallback_provider text REFERENCES ai_providers (id),
  fallback_model text CHECK (fallback_model IS NULL OR length(fallback_model) BETWEEN 1 AND 100),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((fallback_provider IS NULL) = (fallback_model IS NULL))
);
CREATE TRIGGER ai_routes_updated_at BEFORE UPDATE ON ai_routes
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Le journal des appels dit chez qui l'appel est parti.
ALTER TABLE ai_calls ADD COLUMN provider text NOT NULL DEFAULT 'anthropic';
