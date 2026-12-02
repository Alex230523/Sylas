-- Lot 03 · Documents et admin (docs/cahier-des-charges/documents.md,
-- src/domains/documents, ADR 0025).
--
-- Deux rangements :
-- - le COFFRE de SYLAS, pour les papiers d'identité et les documents de santé :
--   le fichier est chiffré par l'application (AES-256-GCM, ADR 0007) et
--   gardé dans PostgreSQL, donc dans chaque sauvegarde ; son nom de fichier
--   aussi, et son titre pour un document de santé ;
-- - PAPERLESS-NGX (sur le NAS), pour les factures, contrats, garanties et le
--   reste de l'administratif : OCR et classement automatique. SYLAS en garde
--   une fiche (titre, correspondant, type, étiquettes, dates) et renvoie vers
--   Paperless pour le fichier.
--
-- La date d'expiration (passeport, contrat, garantie) vit dans SYLAS, quel que
-- soit le rangement : la règle « Documents qui expirent » en tire une tâche.

CREATE TABLE documents (
  item_id uuid PRIMARY KEY REFERENCES items (id) ON DELETE CASCADE,
  storage text NOT NULL CHECK (storage IN ('vault', 'paperless')),
  category text NOT NULL
    CHECK (category IN ('identite', 'sante', 'administratif', 'facture', 'contrat', 'garantie', 'autre')),

  -- Coffre. Titre chiffré pour un document de santé (l'élément porte alors
  -- « Document médical ») ; nom de fichier toujours chiffré.
  title_enc text,
  file_name_enc text,
  mime_type text CHECK (mime_type IS NULL OR mime_type IN ('application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic')),
  size_bytes integer CHECK (size_bytes IS NULL OR size_bytes BETWEEN 1 AND 20971520),

  -- Paperless-ngx.
  connector_id text REFERENCES connectors (id) ON DELETE CASCADE,
  paperless_id integer CHECK (paperless_id IS NULL OR paperless_id > 0),
  correspondent text CHECK (correspondent IS NULL OR length(correspondent) <= 200),
  document_type text CHECK (document_type IS NULL OR length(document_type) <= 200),
  tags text[] NOT NULL DEFAULT '{}',
  remote_modified_at timestamptz,

  -- Commun.
  document_date date,
  expires_on date,
  -- Combien de jours avant l'expiration la tâche « Renouveler » apparaît.
  remind_days integer NOT NULL DEFAULT 30 CHECK (remind_days BETWEEN 1 AND 365),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (connector_id, paperless_id),
  CHECK (storage <> 'vault' OR (mime_type IS NOT NULL AND size_bytes IS NOT NULL AND file_name_enc IS NOT NULL)),
  CHECK (storage <> 'paperless' OR (connector_id IS NOT NULL AND paperless_id IS NOT NULL)),
  -- Papiers d'identité et documents de santé : toujours chiffrés, jamais dans Paperless.
  CHECK (category NOT IN ('identite', 'sante') OR storage = 'vault'),
  CHECK (category <> 'sante' OR title_enc IS NOT NULL)
);
CREATE INDEX documents_expiring ON documents (expires_on) WHERE expires_on IS NOT NULL;
CREATE TRIGGER documents_updated_at BEFORE UPDATE ON documents
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Contenu chiffré d'un document du coffre, à part : une liste de documents ne
-- lit jamais les fichiers. Contexte de chiffrement : document:<item_id>:content.
CREATE TABLE document_files (
  document_item_id uuid PRIMARY KEY REFERENCES documents (item_id) ON DELETE CASCADE,
  content_enc bytea NOT NULL
);

-- File des documents à ranger, venus d'une pièce jointe de mail ou d'une photo
-- du Raccourci iOS. Le worker les fait avancer :
--   pending  → la boîte mail télécharge la pièce jointe (connecteur mail, envoi)
--   ready    → fichier chiffré ici ; le coffre le range tout de suite,
--              Paperless le reçoit au prochain envoi de son connecteur
--   sent     → Paperless a accepté le fichier (tâche de consommation en cours)
--   done     → document rangé (document_item_id) ; le fichier d'attente est effacé
--   failed   → abandonné après 10 essais ; « Réessayer » dans /documents
CREATE TABLE document_imports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source text NOT NULL CHECK (source IN ('mail_attachment', 'capture')),
  mail_item_id uuid REFERENCES items (id) ON DELETE CASCADE,
  mail_connector_id text REFERENCES connectors (id) ON DELETE CASCADE,
  attachment_id text CHECK (attachment_id IS NULL OR length(attachment_id) <= 2000),
  destination text NOT NULL CHECK (destination IN ('vault', 'paperless')),
  category text NOT NULL
    CHECK (category IN ('identite', 'sante', 'administratif', 'facture', 'contrat', 'garantie', 'autre')),
  -- Titre et nom de fichier chiffrés (une pièce jointe médicale ne doit rien dire en clair).
  title_enc text,
  file_name_enc text,
  mime_type text,
  size_bytes integer CHECK (size_bytes IS NULL OR size_bytes BETWEEN 1 AND 20971520),
  -- Fichier en attente, chiffré. Contexte : document-import:<id>:content.
  content_enc bytea,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'ready', 'sent', 'done', 'failed')),
  paperless_connector_id text REFERENCES connectors (id) ON DELETE CASCADE,
  paperless_task_id text CHECK (paperless_task_id IS NULL OR length(paperless_task_id) <= 100),
  document_item_id uuid REFERENCES items (id) ON DELETE SET NULL,
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (source <> 'mail_attachment' OR (mail_item_id IS NOT NULL AND mail_connector_id IS NOT NULL AND attachment_id IS NOT NULL)),
  CHECK (destination <> 'paperless' OR category NOT IN ('identite', 'sante')),
  CHECK (status <> 'ready' OR content_enc IS NOT NULL)
);
CREATE INDEX document_imports_open ON document_imports (status, next_attempt_at) WHERE status IN ('pending', 'ready', 'sent');
CREATE UNIQUE INDEX document_imports_one_per_attachment ON document_imports (mail_item_id, attachment_id)
  WHERE source = 'mail_attachment' AND status <> 'failed';
CREATE TRIGGER document_imports_updated_at BEFORE UPDATE ON document_imports
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Raccourci iOS « Range ce ticket » (photo ou PDF vers Paperless, ou le coffre
-- si Paperless n'est pas branché) : un jeton de portée « documents » n'ouvre
-- que cette porte, comme les portées « capture » et « assistant » (ADR 0015).
ALTER TABLE capture_tokens DROP CONSTRAINT capture_tokens_scope_check;
ALTER TABLE capture_tokens ADD CONSTRAINT capture_tokens_scope_check CHECK (scope IN ('capture', 'assistant', 'documents'));
