-- 0046_agents.sql
-- Pourquoi cette migration : lot 17, ADR 0047 et 0050. Un agent (Claude
-- Desktop, Claude Code, plus tard ChatGPT ou Dot) est une identité : un jeton
-- dont seule l'empreinte est gardée, les modules qu'Alex lui ouvre, un débit,
-- une date de fin, un journal ; révocable d'un geste, avec un arrêt général.
-- La matrice d'autonomie se lit dans le code (politique de chaque action) ;
-- Alex peut la resserrer, ou desserrer une validation, agent par agent.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué.

CREATE TABLE agents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 60),
  client text NOT NULL CHECK (client IN ('claude-desktop', 'claude-code', 'chatgpt', 'dot', 'autre')),
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  -- Quatre derniers caractères, pour reconnaître le jeton dans la liste.
  token_hint text NOT NULL CHECK (length(token_hint) = 4),
  -- Ce qu'un agent externe lit entre dans sa mémoire chez son fournisseur :
  -- santé, journal et finances ne lui sont jamais ouverts (ADR 0047).
  modules text[] NOT NULL DEFAULT '{}' CHECK (NOT (modules && ARRAY['sante', 'journal', 'finances'])),
  per_minute integer NOT NULL DEFAULT 20 CHECK (per_minute BETWEEN 1 AND 120),
  per_day integer NOT NULL DEFAULT 300 CHECK (per_day BETWEEN 1 AND 5000),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);

-- Écart à la politique d'une action pour un agent (ADR 0050). Une action
-- interdite aux agents le reste quoi qu'on écrive ici (vérifié par le code).
CREATE TABLE agent_policies (
  agent_id uuid NOT NULL REFERENCES agents (id) ON DELETE CASCADE,
  action_name text NOT NULL CHECK (action_name ~ '^[a-z_]+(\.[a-z_]+)+$'),
  policy text NOT NULL CHECK (policy IN ('autonomous', 'validation', 'forbidden')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (agent_id, action_name)
);

-- Journal d'un agent : quoi (le nom d'un outil ou d'une action), quand, et
-- l'issue. Jamais les paramètres ni la réponse. Gardé 90 jours.
CREATE TABLE agent_calls (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  agent_id uuid NOT NULL REFERENCES agents (id) ON DELETE CASCADE,
  at timestamptz NOT NULL DEFAULT now(),
  kind text NOT NULL CHECK (kind IN ('read', 'action')),
  name text NOT NULL CHECK (name ~ '^[a-z_]+(\.[a-z_]+)*$' AND length(name) <= 80),
  outcome text NOT NULL CHECK (outcome IN ('ok', 'proposed', 'denied', 'limited', 'error'))
);
CREATE INDEX agent_calls_recent ON agent_calls (agent_id, at DESC);

-- Arrêt général : tant qu'il est posé, aucun agent n'agit ni ne lit, l'assistant compris.
ALTER TABLE ai_settings ADD COLUMN agents_paused_at timestamptz;

-- Une action « sur validation » demandée par un agent devient une proposition.
ALTER TABLE ai_proposals DROP CONSTRAINT ai_proposals_source_check;
ALTER TABLE ai_proposals ADD CONSTRAINT ai_proposals_source_check CHECK (source IN ('assistant', 'siri', 'automation', 'agent'));
