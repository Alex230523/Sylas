-- 202612311814_messages_rendez_vous_proposes.sql
-- Pourquoi cette migration : SYLAS propose d'ajouter à l'agenda un rendez-vous lu dans une conversation
-- (maquette « À valider · Messages », nouveauté 1). Seule la réponse d'Alex s'enregistre, pour ne pas
-- reproposer : la phrase n'y est pas, seulement son empreinte.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

CREATE TABLE message_meeting_answers (
  thread_id uuid NOT NULL REFERENCES message_threads (id) ON DELETE CASCADE,
  -- Empreinte du message et de sa phrase : jamais le texte.
  proposal_key text NOT NULL CHECK (proposal_key ~ '^[0-9a-f]{64}$'),
  answer text NOT NULL CHECK (answer IN ('added', 'ignored')),
  event_item_id uuid REFERENCES items (id) ON DELETE SET NULL,
  answered_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (thread_id, proposal_key)
);
