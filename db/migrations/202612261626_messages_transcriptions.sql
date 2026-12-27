-- 202612261626_messages_transcriptions.sql
-- Pourquoi cette migration : Communication V7, MSG9 (étape 17B, ADR 0066). Le texte d'un vocal déjà apporté à la demande
-- d'Alex, écrit par un moteur local (whisper.cpp), sans qu'aucun son ne sorte. Il reste quand le son est effacé après sept
-- jours, et part avec le message.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

CREATE TABLE message_transcripts (
  entry_id uuid NOT NULL REFERENCES message_entries (id) ON DELETE CASCADE,
  -- La place de la pièce dans le message, comme dans message_media_files.
  media_index smallint NOT NULL CHECK (media_index BETWEEN 0 AND 19),
  -- « empty » : le moteur a écouté et n'a trouvé aucune parole.
  status text NOT NULL CHECK (status IN ('running', 'ready', 'empty', 'failed')),
  -- Un code court, jamais un texte du moteur.
  error text CHECK (error IS NULL OR error IN ('illisible', 'trop_long', 'moteur', 'delai')),
  attempts smallint NOT NULL DEFAULT 1 CHECK (attempts BETWEEN 1 AND 3),
  -- Chiffré (encryptField, contexte message_transcripts/<message>/<place>) : passages, instants, passages incertains.
  content_encrypted text,
  language text CHECK (language IS NULL OR length(language) <= 40),
  model text CHECK (model IS NULL OR length(model) <= 80),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (entry_id, media_index),
  CHECK ((status = 'ready') = (content_encrypted IS NOT NULL)),
  CHECK ((status = 'failed') = (error IS NOT NULL))
);
