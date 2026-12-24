-- 202612240800_mails_regles_expediteurs.sql
-- Pourquoi cette migration : Communication V7, M5 et M6 (étape 11A). Signaler comme spam, bloquer un expéditeur,
-- noter un désabonnement demandé, et des règles de classement à trois portées : ce fil, cette adresse, tout le domaine.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

ALTER TABLE mail_outbox DROP CONSTRAINT mail_outbox_operation_check;
ALTER TABLE mail_outbox
  ADD CONSTRAINT mail_outbox_operation_check
  CHECK (operation IN ('send', 'archive', 'mark_read', 'mark_unread', 'star', 'unstar', 'trash', 'untrash', 'spam', 'unspam'));

-- Une adresse, ou « @domaine » : ses prochains mails vont dans les Indésirables dès leur arrivée.
CREATE TABLE mail_blocked_senders (
  sender text PRIMARY KEY CHECK (sender = lower(sender) AND length(sender) BETWEEN 3 AND 320 AND position('@' IN sender) > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Désabonnement demandé par Alex (jamais par SYLAS seul) : sert à dire ce qui arrive encore ensuite.
CREATE TABLE mail_unsubscribes (
  sender text PRIMARY KEY CHECK (sender = lower(sender) AND length(sender) BETWEEN 3 AND 320),
  method text NOT NULL CHECK (method IN ('link', 'mail')),
  requested_at timestamptz NOT NULL DEFAULT now()
);

-- Règles de classement. Le projet d'une adresse ou d'un domaine reste dans mail_sender_contexts ; ici, le projet d'un
-- fil, et les catégories des trois portées.
CREATE TABLE mail_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope text NOT NULL CHECK (scope IN ('thread', 'address', 'domain')),
  sender text CHECK (sender IS NULL OR (sender = lower(sender) AND length(sender) BETWEEN 3 AND 320)),
  connector_id text REFERENCES connectors (id) ON DELETE CASCADE,
  thread_key text CHECK (thread_key IS NULL OR length(thread_key) BETWEEN 1 AND 500),
  category_id text REFERENCES communication_categories (id),
  context_id text REFERENCES contexts (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((category_id IS NULL) <> (context_id IS NULL)),
  CHECK (context_id IS NULL OR scope = 'thread'),
  CHECK ((scope = 'thread' AND connector_id IS NOT NULL AND thread_key IS NOT NULL AND sender IS NULL)
      OR (scope <> 'thread' AND connector_id IS NULL AND thread_key IS NULL AND sender IS NOT NULL
          AND (scope = 'domain') = (left(sender, 1) = '@')))
);
CREATE UNIQUE INDEX mail_rules_sender_category ON mail_rules (sender, category_id) WHERE sender IS NOT NULL;
CREATE UNIQUE INDEX mail_rules_thread_category ON mail_rules (connector_id, thread_key, category_id) WHERE category_id IS NOT NULL AND sender IS NULL;
CREATE UNIQUE INDEX mail_rules_thread_context ON mail_rules (connector_id, thread_key) WHERE context_id IS NOT NULL;

-- La règle d'où vient un classement : la retirer retire ce qu'elle avait rangé, jamais un choix fait à la main.
ALTER TABLE mail_categories ADD COLUMN rule_id uuid REFERENCES mail_rules (id) ON DELETE CASCADE;
CREATE INDEX mail_categories_rule ON mail_categories (rule_id) WHERE rule_id IS NOT NULL;

-- Une application de projet, avec le projet d'avant de chaque mail : c'est ce qui permet de l'annuler.
CREATE TABLE mail_context_runs (
  id uuid PRIMARY KEY,
  scope text NOT NULL CHECK (scope IN ('thread', 'address', 'domain')),
  sender text,
  connector_id text REFERENCES connectors (id) ON DELETE CASCADE,
  thread_key text,
  context_id text NOT NULL REFERENCES contexts (id) ON DELETE CASCADE,
  previous_context_id text REFERENCES contexts (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE mail_context_run_items (
  run_id uuid NOT NULL REFERENCES mail_context_runs (id) ON DELETE CASCADE,
  mail_item_id uuid NOT NULL REFERENCES mail_messages (item_id) ON DELETE CASCADE,
  previous_context_id text REFERENCES contexts (id) ON DELETE SET NULL,
  PRIMARY KEY (run_id, mail_item_id)
);
