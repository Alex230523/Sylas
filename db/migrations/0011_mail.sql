-- Lot 02 · Module Mails + tri IA (docs/cahier-des-charges/mails.md, src/domains/mail, ADR 0018).
--
-- Un mail est un « élément » (items : sujet en titre, résumé de l'IA en résumé,
-- contexte) ; mail_messages garde l'archive locale complète du message. Les
-- comptes sont des connecteurs (gmail, outlook) : leurs jetons OAuth sont
-- chiffrés dans connectors.secrets_encrypted.

-- Applications OAuth créées par Alex chez Google (Gmail, Workspace de Prêt) et
-- Microsoft (Outlook.com) : SYLAS s'en sert pour demander l'accès aux boîtes.
CREATE TABLE oauth_apps (
  provider text PRIMARY KEY CHECK (provider IN ('google', 'microsoft')),
  client_id text NOT NULL CHECK (length(client_id) BETWEEN 8 AND 300),
  -- Secret client, chiffré (contexte « oauth:<fournisseur>:secret »).
  client_secret_encrypted text NOT NULL,
  -- Quatre derniers caractères du secret, pour le reconnaître.
  client_secret_hint text NOT NULL CHECK (length(client_secret_hint) = 4),
  -- Microsoft : un secret expire (24 mois au plus) ; SYLAS prévient 30 jours avant.
  secret_expires_on date,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER oauth_apps_updated_at BEFORE UPDATE ON oauth_apps
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Demandes d'autorisation en cours (10 minutes au plus) : protection CSRF
-- (paramètre « state ») et vérificateur PKCE.
CREATE TABLE oauth_states (
  -- Empreinte SHA-256 du paramètre state : la valeur elle-même ne reste qu'au navigateur.
  state_hash text PRIMARY KEY CHECK (state_hash ~ '^[0-9a-f]{64}$'),
  provider text NOT NULL CHECK (provider IN ('google', 'microsoft')),
  -- Vérificateur PKCE, chiffré : il ne sert qu'à l'échange du code.
  code_verifier_encrypted text NOT NULL,
  -- Réglages choisis avant de partir chez le fournisseur (libellé, contexte du compte).
  account jsonb NOT NULL CHECK (jsonb_typeof(account) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  CHECK (expires_at > created_at)
);

CREATE TABLE mail_messages (
  item_id uuid PRIMARY KEY REFERENCES items (id) ON DELETE CASCADE,
  connector_id text NOT NULL REFERENCES connectors (id) ON DELETE CASCADE,
  -- Identifiant du message chez le fournisseur (Gmail ou Microsoft Graph).
  provider_id text NOT NULL CHECK (length(provider_id) BETWEEN 1 AND 500),
  thread_id text,
  -- En-têtes de fil (Message-ID, In-Reply-To, References) : une réponse reste dans le fil.
  message_id_header text,
  in_reply_to text,
  references_header text,
  -- Dossier normalisé, quel que soit le fournisseur.
  folder text NOT NULL CHECK (folder IN ('inbox', 'sent', 'archive', 'drafts', 'spam', 'trash', 'other')),
  labels text[] NOT NULL DEFAULT '{}',
  from_address text,
  from_name text,
  to_addresses jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(to_addresses) = 'array'),
  cc_addresses jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(cc_addresses) = 'array'),
  reply_to jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(reply_to) = 'array'),
  subject text NOT NULL DEFAULT '',
  snippet text NOT NULL DEFAULT '',
  -- Corps en texte (pour la recherche et l'IA) et HTML d'origine (affiché après nettoyage).
  body_text text,
  body_html text,
  sent_at timestamptz,
  received_at timestamptz NOT NULL,
  is_read boolean NOT NULL DEFAULT false,
  is_starred boolean NOT NULL DEFAULT false,
  -- Pièces jointes : nom, type, taille et identifiant seulement (contenu téléchargé à la demande).
  attachments jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(attachments) = 'array'),
  -- En-têtes de liste : repèrent newsletters et notifications sans appeler l'IA.
  list_unsubscribe text,
  list_id text,
  is_bulk boolean NOT NULL DEFAULT false,
  size_bytes integer CHECK (size_bytes IS NULL OR size_bytes >= 0),
  -- « Traité » dans SYLAS ; ne change rien dans la boîte du fournisseur.
  handled_at timestamptz,
  -- Supprimé chez le fournisseur : le message reste dans l'archive locale.
  removed_remotely_at timestamptz,
  synced_at timestamptz NOT NULL DEFAULT now(),
  -- Recherche plein texte dans le corps (la recherche ⌘K couvre déjà sujet et résumé).
  body_search tsvector GENERATED ALWAYS AS (to_tsvector('sylas_fr', left(coalesce(body_text, ''), 200000))) STORED,
  UNIQUE (connector_id, provider_id)
);
CREATE INDEX mail_messages_received ON mail_messages (received_at DESC);
CREATE INDEX mail_messages_thread ON mail_messages (connector_id, thread_id);
CREATE INDEX mail_messages_open_inbox ON mail_messages (received_at DESC) WHERE folder = 'inbox' AND handled_at IS NULL;
CREATE INDEX mail_messages_body_search ON mail_messages USING gin (body_search);
CREATE INDEX mail_messages_message_id ON mail_messages (message_id_header) WHERE message_id_header IS NOT NULL;

-- Tri d'un mail : par l'IA (Claude Haiku), par des règles (en-têtes de liste),
-- ou corrigé par Alex. Une ligne par mail, créée « en attente » à l'arrivée.
CREATE TABLE mail_triage (
  item_id uuid PRIMARY KEY REFERENCES mail_messages (item_id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'done', 'skipped', 'failed')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  type text CHECK (type IN ('action', 'info', 'facture', 'billet', 'commande', 'newsletter')),
  -- 1 basse, 2 normale, 3 haute, 4 critique (même échelle que l'importance des tâches).
  urgency smallint CHECK (urgency BETWEEN 1 AND 4),
  summary text CHECK (summary IS NULL OR length(summary) <= 300),
  due_on date,
  due_reason text CHECK (due_reason IS NULL OR length(due_reason) <= 200),
  needs_reply boolean,
  -- Données extraites (colis, demande d'un utilisateur d'une app) : schéma dans src/domains/mail/triage.ts.
  extracted jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(extracted) = 'object'),
  method text CHECK (method IN ('ai', 'rules', 'owner')),
  model text,
  prompt_version text,
  -- Pourquoi un mail n'est pas trié par l'IA (« ancien », « clé absente »…).
  skip_reason text CHECK (skip_reason IS NULL OR length(skip_reason) <= 200),
  -- Corrigé par Alex : l'IA ne repasse plus dessus.
  corrected_at timestamptz,
  triaged_at timestamptz,
  last_error text CHECK (last_error IS NULL OR length(last_error) <= 300),
  CHECK (status <> 'done' OR (type IS NOT NULL AND urgency IS NOT NULL AND method IS NOT NULL))
);
CREATE INDEX mail_triage_pending ON mail_triage (next_attempt_at) WHERE status = 'pending';

-- Réponses : proposées par l'IA ou écrites par Alex, envoyées SEULEMENT quand
-- Alex clique « Envoyer » (boîte d'envoi ci-dessous).
CREATE TABLE mail_drafts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mail_item_id uuid NOT NULL REFERENCES mail_messages (item_id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'queued', 'sent', 'failed', 'discarded')),
  to_addresses jsonb NOT NULL CHECK (jsonb_typeof(to_addresses) = 'array'),
  cc_addresses jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(cc_addresses) = 'array'),
  subject text NOT NULL CHECK (length(subject) <= 500),
  body text NOT NULL CHECK (length(body) <= 50000),
  ai_generated boolean NOT NULL DEFAULT false,
  edited_by_owner boolean NOT NULL DEFAULT false,
  -- « Suivre la réponse » coché à l'envoi : automatisation « En attente de
  -- réponse » (tâche en attente, relance proposée après 5 jours).
  follow_up boolean NOT NULL DEFAULT false,
  -- Message-ID choisi par SYLAS : après une réponse perdue, on vérifie chez le
  -- fournisseur que le mail n'est pas déjà parti avant de le renvoyer.
  message_id_header text NOT NULL,
  -- Brouillon créé chez Microsoft avant l'envoi (Graph).
  provider_draft_id text,
  provider_message_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  queued_at timestamptz,
  sent_at timestamptz,
  last_error text CHECK (last_error IS NULL OR length(last_error) <= 300),
  CHECK ((status = 'sent') = (sent_at IS NOT NULL))
);
CREATE UNIQUE INDEX mail_drafts_one_open ON mail_drafts (mail_item_id) WHERE status IN ('draft', 'queued', 'failed');
CREATE TRIGGER mail_drafts_updated_at BEFORE UPDATE ON mail_drafts
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Boîte d'envoi vers Gmail / Outlook : envoi d'une réponse, rangement dans les
-- archives du fournisseur. Toujours à la demande d'Alex (ou d'une règle qu'il a activée).
CREATE TABLE mail_outbox (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  connector_id text NOT NULL REFERENCES connectors (id) ON DELETE CASCADE,
  operation text NOT NULL CHECK (operation IN ('send', 'archive', 'mark_read')),
  draft_id uuid REFERENCES mail_drafts (id) ON DELETE CASCADE,
  mail_item_id uuid REFERENCES mail_messages (item_id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'done', 'failed', 'cancelled')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  last_error text CHECK (last_error IS NULL OR length(last_error) <= 300),
  created_at timestamptz NOT NULL DEFAULT now(),
  done_at timestamptz,
  CHECK ((operation = 'send') = (draft_id IS NOT NULL)),
  CHECK (operation = 'send' OR mail_item_id IS NOT NULL)
);
CREATE INDEX mail_outbox_due ON mail_outbox (connector_id, next_attempt_at) WHERE status = 'pending';
CREATE UNIQUE INDEX mail_outbox_one_pending_send ON mail_outbox (draft_id) WHERE status = 'pending' AND operation = 'send';
CREATE UNIQUE INDEX mail_outbox_one_pending_op ON mail_outbox (mail_item_id, operation) WHERE status = 'pending' AND operation <> 'send';

-- Colis attendus (automatisation « Colis et retours ») : un élément « colis »,
-- repéré par le marchand et le numéro de commande dans les mails de commande et d'expédition.
CREATE TABLE parcels (
  item_id uuid PRIMARY KEY REFERENCES items (id) ON DELETE CASCADE,
  merchant text NOT NULL CHECK (length(trim(merchant)) BETWEEN 1 AND 120),
  order_number text CHECK (order_number IS NULL OR length(order_number) <= 100),
  carrier text CHECK (carrier IS NULL OR length(carrier) <= 80),
  tracking_number text CHECK (tracking_number IS NULL OR length(tracking_number) <= 100),
  tracking_url text CHECK (tracking_url IS NULL OR tracking_url ~ '^https://'),
  ordered_on date,
  expected_on date,
  delivered_on date,
  -- Fin du délai de retour : 14 jours après la livraison (ou après la commande si la livraison est inconnue).
  return_until date,
  status text NOT NULL DEFAULT 'ordered' CHECK (status IN ('ordered', 'shipped', 'delivered', 'returned', 'cancelled')),
  return_reminded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX parcels_order ON parcels (lower(merchant), order_number) WHERE order_number IS NOT NULL;
CREATE INDEX parcels_open ON parcels (expected_on) WHERE status IN ('ordered', 'shipped');
CREATE TRIGGER parcels_updated_at BEFORE UPDATE ON parcels
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
