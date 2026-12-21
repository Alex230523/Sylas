-- 202612211845_messages_lecture_classement.sql
-- Pourquoi cette migration : Communication V7, étape 05C (MSG5, MSG7, MSG8). Chaque conversation garde où Alex
-- en est de sa lecture (un curseur dans l'ordre natif de la source), son étoile « Favori », son épinglage et ses
-- catégories (le référentiel commun aux Mails). Une demande de lecture vers la source attend la relève du Mac.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

ALTER TABLE message_threads
  ADD COLUMN read_sort_key text CHECK (read_sort_key IS NULL OR length(read_sort_key) BETWEEN 1 AND 120),
  ADD COLUMN read_at timestamptz,
  ADD COLUMN favorite_at timestamptz,
  ADD COLUMN pinned_at timestamptz;

-- Ce qui est déjà relevé compte comme lu : un historique de plusieurs années n'arrive pas d'un coup en « non lu ».
UPDATE message_threads t
   SET read_sort_key = (SELECT max(e.sort_key) FROM message_entries e WHERE e.thread_id = t.id), read_at = now()
 WHERE EXISTS (SELECT 1 FROM message_entries e WHERE e.thread_id = t.id);

-- Les 22 catégories des Mails, pour une conversation entière (jamais un message isolé) ; plusieurs possibles.
CREATE TABLE message_thread_categories (
  thread_id uuid NOT NULL REFERENCES message_threads (id) ON DELETE CASCADE,
  category_id text NOT NULL REFERENCES communication_categories (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (thread_id, category_id)
);
CREATE INDEX message_thread_categories_category ON message_thread_categories (category_id);

-- « Lu » à reporter dans la source (Beeper, par l'agent du Mac) : jusqu'où, et où en est la demande. Une seule en
-- attente par conversation ; la plus récente remplace l'ancienne. Slack n'a pas le droit d'écrire : rien n'y part.
CREATE TABLE message_read_marks (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  thread_id uuid NOT NULL REFERENCES message_threads (id) ON DELETE CASCADE,
  up_to_sort_key text NOT NULL CHECK (length(up_to_sort_key) BETWEEN 1 AND 120),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'done', 'failed', 'cancelled')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error text CHECK (last_error IS NULL OR length(last_error) <= 300),
  created_at timestamptz NOT NULL DEFAULT now(),
  done_at timestamptz
);
CREATE UNIQUE INDEX message_read_marks_one_pending ON message_read_marks (thread_id) WHERE status = 'pending';
