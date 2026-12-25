-- 202612251304_messages_projets_ecartes.sql
-- Pourquoi cette migration : Communication V7, étape 15B (MSG5, choix 22 à 26). SYLAS propose d'associer une conversation
-- à un projet ; une proposition écartée, ou un projet qu'Alex a retiré, ne revient pas sans élément plus récent.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

CREATE TABLE message_project_refusals (
  thread_id uuid NOT NULL REFERENCES message_threads (id) ON DELETE CASCADE,
  context_id text NOT NULL REFERENCES contexts (id) ON DELETE CASCADE,
  refused_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (thread_id, context_id)
);
