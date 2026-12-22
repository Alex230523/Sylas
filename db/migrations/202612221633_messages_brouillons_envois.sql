-- 202612221633_messages_brouillons_envois.sql
-- Pourquoi cette migration : Communication V7, étape 07D (MSG9). Le brouillon d'une réponse dans Messages est gardé
-- par conversation et sous-fil (il ne passe jamais d'une conversation à une autre), chiffré comme les messages ; et
-- une file d'envoi attend la relève du Mac, qui n'enverra que pour les comptes où elle déclare l'envoi testé.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

CREATE TABLE message_drafts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Une seule personne écrit aujourd'hui ; la colonne garde la règle « par propriétaire » explicite.
  owner text NOT NULL DEFAULT 'owner' CHECK (owner ~ '^[a-z0-9:_-]{1,64}$'),
  -- « thread/<uuid> », « slack/<id> » ou « shared/<id> » : la clé de la conversation dans l'écran Messages.
  conversation_key text NOT NULL CHECK (conversation_key ~ '^(thread|slack|shared)/[A-Za-z0-9:._-]{1,120}$'),
  thread_id uuid REFERENCES message_threads (id) ON DELETE CASCADE,
  sub_thread text NOT NULL DEFAULT '' CHECK (length(sub_thread) <= 120),
  -- Texte du brouillon et message cité, chiffrés (contexte message_drafts/<id>).
  content_encrypted text NOT NULL,
  reply_to_entry uuid REFERENCES message_entries (id) ON DELETE SET NULL,
  revision integer NOT NULL DEFAULT 1 CHECK (revision >= 1),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner, conversation_key, sub_thread)
);
CREATE TRIGGER message_drafts_updated_at BEFORE UPDATE ON message_drafts
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE message_sends (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id uuid NOT NULL REFERENCES message_threads (id) ON DELETE CASCADE,
  sub_thread text NOT NULL DEFAULT '' CHECK (length(sub_thread) <= 120),
  -- Le même jeton pour un double clic ou une reprise réseau : un seul envoi.
  client_token uuid NOT NULL UNIQUE,
  content_encrypted text NOT NULL,
  -- Empreinte du texte (clé de SYLAS) : retrouver l'envoi dans l'historique sans garder le texte en clair.
  text_digest text NOT NULL CHECK (text_digest ~ '^[a-z0-9-]{1,32}\.[0-9a-f]{64}$'),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'claimed', 'sent', 'failed', 'uncertain', 'cancelled')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  -- Un code court, jamais un texte de la source.
  error_code text CHECK (error_code IN ('indisponible', 'refuse', 'introuvable', 'delai', 'autre')),
  native_key text CHECK (native_key ~ '^[a-z0-9-]{1,32}\.[0-9a-f]{64}$'),
  entry_id uuid REFERENCES message_entries (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  claimed_at timestamptz,
  done_at timestamptz
);
CREATE INDEX message_sends_open ON message_sends (created_at) WHERE status IN ('pending', 'claimed', 'uncertain');
CREATE INDEX message_sends_thread ON message_sends (thread_id, created_at DESC);
