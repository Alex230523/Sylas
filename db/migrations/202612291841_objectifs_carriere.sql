-- 202612291841_objectifs_carriere.sql
-- Pourquoi cette migration : Objectifs réunis (ADR 0074), demande d'Alex du
-- 29/12/2026 : des objectifs de carrière, avec un cadre par projet de SYLAS
-- et un cadre « Mon emploi » (ADR 0076). Un objectif de carrière est un
-- élément (`items.kind = 'career_goal'`) rattaché à un projet existant ou à
-- l'emploi ; sa mesure, facultative, se tient à la main.
-- Aucun accord au rôle des proches : la table reste à Alex.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

CREATE TABLE career_goals (
  item_id uuid PRIMARY KEY REFERENCES items (id) ON DELETE CASCADE,
  -- Le cadre : un projet de SYLAS, ou l'emploi. Un projet supprimé laisse l'objectif « sans projet ».
  frame text NOT NULL CHECK (frame IN ('project', 'job')),
  project_id uuid REFERENCES projects (item_id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'achieved', 'abandoned')),
  starts_on date NOT NULL,
  target_on date,
  achieved_on date,
  -- Mesure facultative, tenue à la main : « 3 clients sur 10 ».
  target numeric(14, 2) CHECK (target IS NULL OR target > 0),
  value numeric(14, 2) NOT NULL DEFAULT 0 CHECK (value >= 0),
  unit text CHECK (unit IS NULL OR char_length(unit) <= 40),
  CHECK (frame = 'project' OR project_id IS NULL),
  CHECK ((status = 'achieved') = (achieved_on IS NOT NULL)),
  CHECK (target_on IS NULL OR target_on >= starts_on)
);
CREATE INDEX career_goals_project ON career_goals (project_id) WHERE project_id IS NOT NULL;
