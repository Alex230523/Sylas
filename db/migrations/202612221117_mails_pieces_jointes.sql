-- Communication V7, étape 07B (dernière partie, M11) : pièces jointes et images d'un mail rédigé dans SYLAS.
-- - Un fichier joint par Alex est gardé chiffré (contenu, contexte propre à la ligne) jusqu'à l'envoi, puis effacé :
--   le mail envoyé vit chez le fournisseur, SYLAS n'en garde pas une seconde copie. Son nom reste lisible, comme
--   celui des pièces des mails reçus (`mail_messages.attachments`).
-- - Une image dans le texte est une pièce « inline » : elle part dans le mail (Content-ID), jamais par une adresse
--   publique.
-- - Une pièce du mail transféré n'est pas recopiée : la ligne désigne la pièce d'origine, relue chez le fournisseur
--   au moment de l'envoi (pas de doublon dans la base).
-- Additive.

CREATE TABLE mail_draft_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  draft_id uuid NOT NULL REFERENCES mail_drafts (id) ON DELETE CASCADE,
  position integer NOT NULL CHECK (position >= 0),
  file_name text NOT NULL CHECK (length(file_name) BETWEEN 1 AND 255),
  mime_type text NOT NULL CHECK (length(mime_type) BETWEEN 3 AND 200),
  size_bytes integer NOT NULL CHECK (size_bytes >= 0),
  inline boolean NOT NULL DEFAULT false,
  -- Contenu chiffré (encryptBytes, contexte `mail-draft-attachment:<id>:content`) ; NULL pour une pièce reprise.
  content bytea,
  source_item_id uuid REFERENCES items (id) ON DELETE SET NULL,
  source_attachment_id text CHECK (source_attachment_id IS NULL OR length(source_attachment_id) BETWEEN 1 AND 1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT mail_draft_attachments_origin CHECK ((content IS NULL) = (source_attachment_id IS NOT NULL)),
  CONSTRAINT mail_draft_attachments_inline CHECK (NOT inline OR content IS NOT NULL)
);

CREATE INDEX mail_draft_attachments_draft ON mail_draft_attachments (draft_id, position);
