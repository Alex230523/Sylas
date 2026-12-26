-- 202612262040_messages_envoi_fichiers.sql
-- Pourquoi cette migration : Communication V7, étape 18B (MSG9). Une photo ou un fichier part avec une réponse. La pièce
-- appartient au brouillon d'UNE conversation, puis à un envoi ; ses octets s'effacent dès que l'envoi est confirmé.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

CREATE TABLE message_out_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id uuid NOT NULL REFERENCES message_threads (id) ON DELETE CASCADE,
  sub_thread text NOT NULL DEFAULT '' CHECK (length(sub_thread) <= 120),
  -- Vide : la pièce attend dans le brouillon de cette conversation.
  send_id uuid UNIQUE REFERENCES message_sends (id) ON DELETE CASCADE,
  -- Nom du fichier, chiffré (contexte message-out-file:<id>/nom).
  name_encrypted text NOT NULL,
  -- Type lu sur les premiers octets ; vide : fichier quelconque.
  mime text CHECK (mime ~ '^[a-z]+/[a-z0-9.+-]{1,80}$'),
  size integer NOT NULL CHECK (size BETWEEN 1 AND 20971520),
  -- Photo redessinée par le navigateur : ni position ni données de l'appareil.
  cleaned boolean NOT NULL DEFAULT false,
  -- Octets chiffrés (contexte message-out-file:<id>) ; vides une fois l'envoi confirmé ou le délai passé.
  content bytea,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- Une seule pièce par message : c'est ce que Beeper accepte.
CREATE UNIQUE INDEX message_out_files_draft ON message_out_files (thread_id, sub_thread) WHERE send_id IS NULL;

-- Des raisons plus précises quand une pièce ne part pas, et « a_confirmer » quand seule Alex peut dire si c'est la même.
ALTER TABLE message_sends DROP CONSTRAINT message_sends_error_code_check;
ALTER TABLE message_sends ADD CONSTRAINT message_sends_error_code_check
  CHECK (error_code IN ('indisponible', 'refuse', 'introuvable', 'delai', 'trop_lourd', 'format', 'legende', 'a_confirmer', 'autre'));
