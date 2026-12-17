-- 0052_slack.sql
-- Pourquoi cette migration : lot 20, paquet « Sur demande ». Alex utilise
-- Slack : SYLAS y relève ce qui l'attend (messages privés restés sans
-- réponse, mentions), pour « Qui attend quoi », et en fait une tâche d'un clic.
-- On ne garde qu'un extrait du dernier message (pour le reconnaître) et le
-- lien vers Slack ; le reste de la conversation reste dans Slack.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué.

CREATE TABLE slack_waiting (
  -- Une conversation privée (« dm:<canal> ») ou une mention (« mention:<canal>:<ts> »).
  id text PRIMARY KEY CHECK (id ~ '^(dm|mention):[A-Z0-9:.]+$'),
  connector_id text NOT NULL REFERENCES connectors (id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('dm', 'mention')),
  channel_id text NOT NULL,
  -- « #général », ou le nom de la personne d'un message privé.
  place text NOT NULL CHECK (length(place) BETWEEN 1 AND 200),
  author text NOT NULL CHECK (length(author) BETWEEN 1 AND 200),
  excerpt text NOT NULL CHECK (length(excerpt) <= 300),
  -- Messages en attente dans la conversation (un message privé en compte parfois plusieurs).
  messages integer NOT NULL DEFAULT 1 CHECK (messages >= 1),
  permalink text NOT NULL CHECK (permalink ~ '^https://'),
  message_ts text NOT NULL,
  received_at timestamptz NOT NULL,
  -- waiting : Alex n'a pas répondu ; answered : il l'a fait dans Slack ; dismissed : « Ignorer » dans SYLAS.
  status text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'answered', 'dismissed')),
  task_id uuid REFERENCES items (id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX slack_waiting_open ON slack_waiting (received_at DESC) WHERE status = 'waiting';
CREATE TRIGGER slack_waiting_updated_at BEFORE UPDATE ON slack_waiting
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
