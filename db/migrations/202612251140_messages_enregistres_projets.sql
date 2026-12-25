-- 202612251140_messages_enregistres_projets.sql
-- Pourquoi cette migration : Communication V7, étape 15A (MSG5). Alex enregistre une bulle pour la retrouver, et une
-- conversation peut servir plusieurs projets : le principal reste `message_threads.context_id`, les autres sont ici.
-- Un message enregistré n'est qu'un repère : son texte reste, chiffré, à sa seule place.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

CREATE TABLE message_saved_entries (
  entry_id uuid PRIMARY KEY REFERENCES message_entries (id) ON DELETE CASCADE,
  saved_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX message_saved_entries_recent ON message_saved_entries (saved_at DESC);

CREATE TABLE message_thread_contexts (
  thread_id uuid NOT NULL REFERENCES message_threads (id) ON DELETE CASCADE,
  context_id text NOT NULL REFERENCES contexts (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (thread_id, context_id)
);
CREATE INDEX message_thread_contexts_context ON message_thread_contexts (context_id);
