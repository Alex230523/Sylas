-- Lot 02 · Cœur IA (src/ai, ADR 0017) et Assistant SYLAS (src/domains/assistant, ADR 0019).
--
-- Le CONTENU des échanges avec Claude n'est pas stocké dans le journal des
-- appels : seulement ce qu'il faut pour le budget et l'audit (usage, modèle,
-- jetons, coût, durée). Ce qui est utile à Alex (tri d'un mail, briefing,
-- conversation) vit dans la table de son module.

-- Réglages de l'IA et de l'assistant : une seule ligne.
CREATE TABLE ai_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  -- Clé API Anthropic saisie dans Réglages › IA, chiffrée (contexte « ai:anthropic-key »).
  -- Une variable ANTHROPIC_API_KEY du serveur passe devant.
  api_key_encrypted text,
  -- Quatre derniers caractères, pour reconnaître la clé sans l'afficher.
  api_key_hint text CHECK (api_key_hint IS NULL OR length(api_key_hint) = 4),
  -- Plafond de dépense par mois civil (dollars US, prix publics d'Anthropic) :
  -- au-delà, SYLAS n'appelle plus Claude jusqu'au mois suivant.
  monthly_budget_usd numeric(8, 2) NOT NULL DEFAULT 10 CHECK (monthly_budget_usd BETWEEN 0 AND 1000),
  -- Lieu de la météo du cockpit et du briefing (Bruxelles par défaut).
  weather_label text NOT NULL DEFAULT 'Bruxelles' CHECK (length(trim(weather_label)) BETWEEN 1 AND 80),
  weather_latitude numeric(8, 5) NOT NULL DEFAULT 50.85045 CHECK (weather_latitude BETWEEN -90 AND 90),
  weather_longitude numeric(8, 5) NOT NULL DEFAULT 4.34878 CHECK (weather_longitude BETWEEN -180 AND 180),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((api_key_encrypted IS NULL) = (api_key_hint IS NULL))
);
INSERT INTO ai_settings DEFAULT VALUES;
CREATE TRIGGER ai_settings_updated_at BEFORE UPDATE ON ai_settings
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Journal des appels à Claude : budget mensuel et écran « Usage » de Réglages › IA.
CREATE TABLE ai_calls (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(),
  -- Usage (src/ai/models.ts) : tri, brouillon, briefing, revue, assistant…
  purpose text NOT NULL CHECK (purpose ~ '^[a-z0-9-]+$'),
  model text NOT NULL,
  -- refused : Claude a refusé de répondre ; budget_exceeded et unavailable : aucun appel n'est parti.
  status text NOT NULL CHECK (status IN ('ok', 'error', 'refused', 'budget_exceeded', 'unavailable')),
  input_tokens integer NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
  output_tokens integer NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
  cache_read_tokens integer NOT NULL DEFAULT 0 CHECK (cache_read_tokens >= 0),
  cache_write_tokens integer NOT NULL DEFAULT 0 CHECK (cache_write_tokens >= 0),
  -- Coût calculé avec la grille de prix de src/ai/models.ts.
  cost_usd numeric(12, 6) NOT NULL DEFAULT 0 CHECK (cost_usd >= 0),
  duration_ms integer NOT NULL DEFAULT 0 CHECK (duration_ms >= 0),
  -- Identifiant de la requête chez Anthropic (pour le support), jamais le contenu.
  request_id text CHECK (request_id IS NULL OR length(request_id) <= 100),
  error text CHECK (error IS NULL OR length(error) <= 300),
  -- Élément concerné (le mail trié…), pour retrouver l'historique d'un élément.
  item_id uuid REFERENCES items (id) ON DELETE SET NULL,
  actor text NOT NULL
);
CREATE INDEX ai_calls_at ON ai_calls (at DESC);
CREATE INDEX ai_calls_item ON ai_calls (item_id) WHERE item_id IS NOT NULL;

-- Conversations avec l'assistant (chat, voix, « Dis Siri, SYLAS »).
CREATE TABLE assistant_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL DEFAULT 'Conversation' CHECK (length(trim(title)) BETWEEN 1 AND 120),
  channel text NOT NULL DEFAULT 'web' CHECK (channel IN ('web', 'siri')),
  -- La conversation a lu un contenu externe (mail, demande d'une app) : à partir
  -- de là, ses outils de proposition refusent d'agir (injection de prompt, ADR 0019).
  tainted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  archived_at timestamptz
);
CREATE INDEX assistant_conversations_recent ON assistant_conversations (updated_at DESC) WHERE archived_at IS NULL;
CREATE TRIGGER assistant_conversations_updated_at BEFORE UPDATE ON assistant_conversations
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Messages d'une conversation, dans l'ordre exact de l'API Messages d'Anthropic :
-- question d'Alex, appels d'outils, résultats, réponse. Les blocs sont gardés
-- tels quels (y compris la réflexion du modèle), sinon l'API refuse la suite.
CREATE TABLE assistant_messages (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  conversation_id uuid NOT NULL REFERENCES assistant_conversations (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  role text NOT NULL CHECK (role IN ('user', 'assistant')),
  api_content jsonb NOT NULL CHECK (jsonb_typeof(api_content) = 'array'),
  -- Texte affiché dans le fil (vide pour les étapes intermédiaires d'outils).
  display_text text NOT NULL DEFAULT '' CHECK (length(display_text) <= 50000),
  -- Noms des outils appelés dans ce message (affichage « SYLAS a consulté… »).
  tools_used text[] NOT NULL DEFAULT '{}'
);
CREATE INDEX assistant_messages_conversation ON assistant_messages (conversation_id, id);

-- Propositions d'action faites par l'IA (assistant, Siri, automatisations) :
-- RIEN n'est exécuté avant qu'Alex ne clique « Valider ».
CREATE TABLE ai_proposals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  -- create_task, create_event, close_app_task… (src/domains/assistant/proposals.ts).
  kind text NOT NULL CHECK (kind ~ '^[a-z_]+$'),
  -- Paramètres, validés par le schéma du type au moment de la proposition ET de l'exécution.
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
  -- Phrase montrée à Alex avant de valider (« Créer la tâche « … » pour demain »).
  summary text NOT NULL CHECK (length(trim(summary)) BETWEEN 1 AND 500),
  source text NOT NULL CHECK (source IN ('assistant', 'siri', 'automation')),
  conversation_id uuid REFERENCES assistant_conversations (id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed', 'accepted', 'rejected', 'failed', 'expired')),
  decided_at timestamptz,
  -- Élément créé ou touché quand la proposition a été acceptée.
  result_item_id uuid REFERENCES items (id) ON DELETE SET NULL,
  error text CHECK (error IS NULL OR length(error) <= 300),
  CHECK ((status = 'proposed') = (decided_at IS NULL))
);
CREATE INDEX ai_proposals_open ON ai_proposals (created_at DESC) WHERE status = 'proposed';
CREATE INDEX ai_proposals_conversation ON ai_proposals (conversation_id) WHERE conversation_id IS NOT NULL;

-- Textes rédigés par l'IA sur une période : briefing du matin, revue du
-- dimanche, digest des newsletters, point hebdomadaire du méga hub.
CREATE TABLE briefings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('morning', 'weekly_review', 'newsletter_digest', 'hub_weekly')),
  -- Jour du briefing, ou premier et dernier jour de la période couverte.
  period_start date NOT NULL,
  period_end date NOT NULL,
  content text NOT NULL CHECK (length(content) BETWEEN 1 AND 20000),
  -- Chiffres de départ (nombre de tâches, de mails…), sans contenu externe.
  facts jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(facts) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (period_end >= period_start),
  UNIQUE (kind, period_start)
);

-- Un jeton de Raccourci iOS a désormais une portée (ADR 0015, complété au lot 2) :
-- « capture » (ajouter une tâche à trier) ou « assistant » (« Dis Siri, SYLAS »).
ALTER TABLE capture_tokens
  ADD COLUMN scope text NOT NULL DEFAULT 'capture' CHECK (scope IN ('capture', 'assistant'));

-- Une notification « info » peut demander l'envoi sur l'iPhone (briefing du
-- matin, rappel de retour d'un colis). Sans cela, seules warning et critical partent.
ALTER TABLE notifications
  ADD COLUMN push boolean NOT NULL DEFAULT false;
