-- Communication V7, étape 02 (MSG2, MSG3) : des conversations durables dans Messages.
--
-- Jusqu'ici, Messages ne gardait que des messages isolés (`shared_messages`, textes privés entrants du Mac)
-- et ce qui attend une réponse dans Slack (`slack_waiting`). Un fil n'existait pas : impossible de relire
-- ses propres réponses, un groupe ou l'historique. Ces tables donnent une identité stable à chaque
-- conversation (source, compte, conversation native) et gardent ses messages dans les deux sens.
--
-- Migration seulement additive : aucune table ni donnée existante n'est modifiée ou retirée. Les anciens
-- messages restent dans `shared_messages` ; quand la relève (contrat 2) les retrouve par leur empreinte
-- d'origine, ils sont rattachés à leur message durable (`entry_id`) et leurs liens (contact, casquette,
-- échéance) passent au fil. Ceux qui ne sont jamais retrouvés restent « à rattacher », tels quels.
-- Retour en arrière : l'ancien code ignore ces tables et la colonne `entry_id` ; rien d'autre à faire.
--
-- Identifiants natifs : jamais en clair dans une colonne indexée. `*_key` est une empreinte HMAC à clé
-- (clé du trousseau, préfixée de son identifiant) : sans la clé, on ne peut pas vérifier qu'un fil connu
-- (un numéro de téléphone dans un identifiant WhatsApp) est dans la base. L'identifiant natif lui-même,
-- utile pour rouvrir le fil dans sa source, est chiffré (`native_ref_encrypted`).

-- Un compte d'une source (un compte Beeper par réseau, un espace Slack) : couverture de l'historique.
CREATE TABLE message_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source text NOT NULL CHECK (source IN ('beeper', 'slack')),
  platform text NOT NULL CHECK (platform IN ('WhatsApp', 'Messenger', 'Instagram', 'LinkedIn', 'Slack')),
  account_key text NOT NULL CHECK (account_key ~ '^[a-z0-9-]{1,32}\.[0-9a-f]{64}$'),
  -- Plus ancien message reçu pour ce compte.
  oldest_seen_at timestamptz,
  -- Le rattrapage des archives est arrivé au début de ce que la source restitue.
  history_complete_at timestamptz,
  last_received_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (source, account_key)
);

CREATE TABLE message_threads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES message_accounts (id) ON DELETE CASCADE,
  native_key text NOT NULL CHECK (native_key ~ '^[a-z0-9-]{1,32}\.[0-9a-f]{64}$'),
  -- Identifiant natif chiffré (contexte `message_threads/<id>`) : rouvrir le fil dans sa source.
  native_ref_encrypted text,
  kind text NOT NULL CHECK (kind IN ('direct', 'group', 'channel')),
  -- Nom du groupe ou de la personne tel que la source le donne, chiffré ; un renommage ne crée pas de fil.
  title_encrypted text,
  person_id uuid REFERENCES crm_people (item_id) ON DELETE SET NULL,
  context_id text REFERENCES contexts (id) ON DELETE SET NULL,
  reply_due date,
  link_revision integer NOT NULL DEFAULT 0,
  -- Exclusion manuelle (MSG3) : plus rien n'est relevé pour ce fil ; elle survit à un renommage et à une
  -- reconnexion, puisqu'elle tient à l'identité du fil et non à son nom.
  excluded_at timestamptz,
  -- Mode privé (MSG3) : hors synthèses, recherche générale, aperçus et notifications ; lecture directe seule.
  private_mode boolean NOT NULL DEFAULT false,
  last_message_at timestamptz,
  last_incoming_at timestamptz,
  -- Le rattrapage est arrivé au premier message que la source restitue pour ce fil (Slack, fil par fil).
  history_complete_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (account_id, native_key)
);
CREATE INDEX message_threads_recent ON message_threads (last_message_at DESC NULLS LAST, id);
CREATE TRIGGER message_threads_updated_at BEFORE UPDATE ON message_threads FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE message_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id uuid NOT NULL REFERENCES message_threads (id) ON DELETE CASCADE,
  native_key text NOT NULL CHECK (native_key ~ '^[a-z0-9-]{1,32}\.[0-9a-f]{64}$'),
  -- Sens d'après le compte : 'out' = écrit par Alex, depuis SYLAS ou depuis un autre appareil.
  direction text NOT NULL CHECK (direction IN ('in', 'out')),
  -- Auteur (nom, texte, pièces jointes décrites, message cité) chiffré, contexte `message_entries/<id>`.
  content_encrypted text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('text', 'media', 'other')),
  sent_at timestamptz NOT NULL,
  -- Ordre natif de la source quand elle en donne un ; sinon l'heure, et l'identifiant départage.
  sort_key text NOT NULL CHECK (length(sort_key) BETWEEN 1 AND 120),
  -- Longueur réelle du texte à la source, et texte coupé par la relève au-delà de sa limite : dit à l'écran.
  text_length integer NOT NULL DEFAULT 0 CHECK (text_length >= 0),
  truncated boolean NOT NULL DEFAULT false,
  revision integer NOT NULL DEFAULT 0,
  edited_at timestamptz,
  -- Suppression confirmée par la source : le contenu est effacé, la ligne garde la place du message.
  deleted_at timestamptz,
  received_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (thread_id, native_key)
);
CREATE INDEX message_entries_order ON message_entries (thread_id, sort_key DESC, id DESC);

-- Ancien message isolé retrouvé par la relève : rattaché à son message durable (et alors masqué de la liste).
ALTER TABLE shared_messages ADD COLUMN entry_id uuid REFERENCES message_entries (id) ON DELETE SET NULL;
CREATE UNIQUE INDEX shared_messages_entry ON shared_messages (entry_id) WHERE entry_id IS NOT NULL;
