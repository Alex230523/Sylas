-- Pourquoi cette migration : plan unique du 18/12/2026, étape 24. Le mode
-- concentration comptait les secondes dans le navigateur : un onglet en
-- arrière-plan ou un Mac en veille faussait le minuteur, une page rechargée le
-- remettait à zéro, et rien ne savait qu'une séance était en cours.
--
-- `focus_sessions` : une séance, son échéance absolue (`ends_at`) quand le
-- minuteur tourne, ses secondes restantes figées (`remaining_seconds`) en
-- pause. Une seule séance ouverte à la fois. Arrivée à zéro, elle reste
-- ouverte : seule une fin explicite (`ended_at`, une fois) la clôt, et seul
-- « Terminé » coche la tâche.
--
-- `notifications.push_held_at` : une notification qu'une séance a empêchée de
-- sonner sur le téléphone ; elle est annoncée d'un seul message à la fin.
CREATE TABLE focus_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid REFERENCES tasks (item_id) ON DELETE SET NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  planned_seconds integer NOT NULL CHECK (planned_seconds BETWEEN 60 AND 21600),
  ends_at timestamptz,
  paused_at timestamptz,
  remaining_seconds integer CHECK (remaining_seconds >= 0),
  ended_at timestamptz,
  outcome text CHECK (outcome IN ('done', 'stopped', 'replaced')),
  CHECK ((ended_at IS NULL) = (outcome IS NULL)),
  -- Ouverte : soit elle tourne (échéance), soit elle est en pause (secondes figées), jamais les deux.
  CHECK (ended_at IS NOT NULL OR ((ends_at IS NULL) <> (paused_at IS NULL))),
  CHECK (paused_at IS NULL OR remaining_seconds IS NOT NULL)
);

CREATE UNIQUE INDEX focus_sessions_one_open ON focus_sessions ((true)) WHERE ended_at IS NULL;
CREATE INDEX focus_sessions_started ON focus_sessions (started_at DESC);

ALTER TABLE notifications ADD COLUMN push_held_at timestamptz;
