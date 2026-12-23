-- 202612231012_messages_alertes_gestes.sql
-- Pourquoi cette migration : Communication V7, étape 09E (MSG9). Règles de notification des messages par
-- conversation, contact, projet ou plateforme ; contenu de l'alerte choisi par Alex et masqué par défaut ; périodes
-- de tranquillité ; gestes ; archivage d'une conversation dans SYLAS seulement. Aucun texte de message ici.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

CREATE TABLE message_alert_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  -- Ce qui vaut sans règle : une alerte discrète, ou rien.
  default_mode text NOT NULL DEFAULT 'notify' CHECK (default_mode IN ('notify', 'silent')),
  -- Faux : l'alerte dit seulement qu'un message est arrivé. Vrai : elle montre les champs choisis.
  detailed boolean NOT NULL DEFAULT false,
  fields text[] NOT NULL DEFAULT '{nom,plateforme}'
    CHECK (fields <@ ARRAY['nom', 'plateforme', 'projet', 'debut', 'resume', 'priorite', 'action']),
  -- Tranquille pendant un événement de l'agenda (hors journée entière et événement annulé).
  quiet_in_events boolean NOT NULL DEFAULT false,
  swipe_left text NOT NULL DEFAULT 'archiver' CHECK (swipe_left IN ('archiver', 'lu', 'aucun')),
  swipe_right text NOT NULL DEFAULT 'lu' CHECK (swipe_right IN ('archiver', 'lu', 'aucun')),
  bubble_swipe boolean NOT NULL DEFAULT true,
  long_press boolean NOT NULL DEFAULT true,
  double_tap text NOT NULL DEFAULT 'actions' CHECK (double_tap IN ('actions', 'repondre', 'aucun')),
  pull_refresh boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO message_alert_settings DEFAULT VALUES;

CREATE TABLE message_alert_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id uuid UNIQUE REFERENCES message_threads (id) ON DELETE CASCADE,
  person_id uuid UNIQUE REFERENCES crm_people (item_id) ON DELETE CASCADE,
  context_id text UNIQUE REFERENCES contexts (id) ON UPDATE CASCADE ON DELETE CASCADE,
  platform text UNIQUE CHECK (platform IN ('WhatsApp', 'Messenger', 'Instagram', 'LinkedIn', 'Slack')),
  mode text NOT NULL CHECK (mode IN ('notify', 'silent')),
  -- Exception explicite : sonne aussi pendant une période de tranquillité.
  through_quiet boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  -- Une règle vise une seule chose.
  CHECK (num_nonnulls(thread_id, person_id, context_id, platform) = 1),
  CHECK (mode = 'notify' OR NOT through_quiet)
);

CREATE TABLE message_quiet_periods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- 1 = lundi … 7 = dimanche : le jour où la période commence. Une fin plus tôt que le début passe minuit.
  days smallint[] NOT NULL CHECK (cardinality(days) BETWEEN 1 AND 7 AND days <@ ARRAY[1, 2, 3, 4, 5, 6, 7]::smallint[]),
  starts_at time NOT NULL,
  ends_at time NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (starts_at <> ends_at)
);

-- Rangée dans SYLAS seulement ; un nouveau message reçu la fait revenir.
ALTER TABLE message_threads ADD COLUMN archived_at timestamptz;
