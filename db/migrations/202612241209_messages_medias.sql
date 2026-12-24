-- 202612241209_messages_medias.sql
-- Pourquoi cette migration : Communication V7, MSG2 et MSG9 (étape 12A). Ouvrir une photo, un vocal ou un fichier d'une
-- conversation : Alex le demande, la relève du Mac va chercher CE fichier dans Beeper, SYLAS le garde chiffré quelques
-- jours puis l'efface. Aucune copie d'avance.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

CREATE TABLE message_media_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_id uuid NOT NULL REFERENCES message_entries (id) ON DELETE CASCADE,
  -- La place de la pièce dans le message, comme la relève les a décrites.
  media_index smallint NOT NULL CHECK (media_index BETWEEN 0 AND 19),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'ready', 'failed')),
  -- Un code court, jamais un texte de la source.
  error text CHECK (error IS NULL OR error IN ('indisponible', 'refuse', 'introuvable', 'expire', 'trop_lourd', 'autre')),
  -- Lu sur les octets reçus, jamais sur ce que la source annonce ; NULL : à télécharger seulement.
  mime text CHECK (mime IS NULL OR length(mime) <= 60),
  size integer CHECK (size IS NULL OR size BETWEEN 1 AND 20971520),
  -- Chiffré (encryptBytes, contexte message-media:<id>).
  content bytea,
  requested_at timestamptz NOT NULL DEFAULT now(),
  received_at timestamptz,
  UNIQUE (entry_id, media_index),
  CHECK ((status = 'ready') = (content IS NOT NULL))
);
CREATE INDEX message_media_files_pending ON message_media_files (requested_at) WHERE status = 'pending';
-- La galerie ne lit que les messages qui portent une pièce.
CREATE INDEX message_entries_media ON message_entries (thread_id, sort_key DESC, id DESC) WHERE kind = 'media' AND deleted_at IS NULL;
