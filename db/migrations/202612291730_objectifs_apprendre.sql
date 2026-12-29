-- 202612291730_objectifs_apprendre.sql
-- Pourquoi cette migration : Objectifs réunis (ADR 0074), demande d'Alex du
-- 29/12/2026 : apprendre de nouvelles compétences et se spécialiser dans des
-- domaines de connaissance, avec un objectif, une durée, un plan, et une
-- liste de ce qu'il voudrait apprendre (ADR 0075). Un apprentissage est un
-- élément (`items.kind = 'learning'`) : son titre et ce qu'il vise sont dans
-- `items` ; les tâches s'y relient par les liens universels, et le temps des
-- séances de concentration de ces tâches se lit depuis `focus_sessions`.
-- Aucun accord au rôle des proches : ces tables restent à Alex.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

CREATE TABLE learning_goals (
  item_id uuid PRIMARY KEY REFERENCES items (id) ON DELETE CASCADE,
  -- Une compétence (savoir faire) ou un domaine de connaissance (savoir).
  kind text NOT NULL DEFAULT 'skill' CHECK (kind IN ('skill', 'domain')),
  -- « wish » : la liste de ce qu'Alex voudrait apprendre un jour.
  stage text NOT NULL DEFAULT 'wish' CHECK (stage IN ('wish', 'active', 'paused', 'done', 'dropped')),
  -- Durée visée, en heures ; vide : l'avancement se lit sur le plan.
  target_hours numeric(7, 1) CHECK (target_hours IS NULL OR target_hours > 0),
  started_on date,
  target_on date,
  finished_on date,
  CHECK ((stage = 'done') = (finished_on IS NOT NULL)),
  CHECK (target_on IS NULL OR started_on IS NULL OR target_on >= started_on)
);
CREATE INDEX learning_goals_stage ON learning_goals (stage);

-- Le plan : des étapes dans l'ordre, cochées une à une.
CREATE TABLE learning_steps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  goal_id uuid NOT NULL REFERENCES learning_goals (item_id) ON DELETE CASCADE,
  position integer NOT NULL CHECK (position >= 0),
  label text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 200),
  due_on date,
  done_on date
);
CREATE INDEX learning_steps_goal ON learning_steps (goal_id, position);

-- Le temps saisi à la main (un cours, une lecture, un atelier).
CREATE TABLE learning_time (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  goal_id uuid NOT NULL REFERENCES learning_goals (item_id) ON DELETE CASCADE,
  spent_on date NOT NULL,
  minutes integer NOT NULL CHECK (minutes BETWEEN 1 AND 1440),
  note text CHECK (note IS NULL OR char_length(note) <= 200),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX learning_time_goal ON learning_time (goal_id, spent_on DESC);
