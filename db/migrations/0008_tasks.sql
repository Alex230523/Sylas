-- Lot 01 · Module Tâches (docs/cahier-des-charges/taches.md, src/domains/tasks).
--
-- Une tâche et un projet sont des « éléments » (table items, ADR 0004) : le
-- titre, les notes (items.summary), le contexte et la recherche ⌘K vivent dans
-- items ; ces tables n'ajoutent que ce qui est propre aux tâches. Supprimer
-- l'élément supprime la ligne liée (ON DELETE CASCADE).

-- Catégories du menu déroulant (« Administratif », « Appels »…), distinctes
-- des contextes : un contexte dit POUR QUI (Tigerstorm, Prêt), une catégorie
-- dit QUEL GENRE de travail.
CREATE TABLE task_categories (
  id text PRIMARY KEY CHECK (id ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  label text NOT NULL CHECK (length(trim(label)) BETWEEN 1 AND 60),
  position integer NOT NULL DEFAULT 0,
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER task_categories_updated_at BEFORE UPDATE ON task_categories
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

INSERT INTO task_categories (id, label, position) VALUES
  ('administratif', 'Administratif', 10),
  ('appels', 'Appels', 20),
  ('courses', 'Courses', 30),
  ('achats', 'Achats', 40),
  ('maison', 'Maison', 50);

CREATE TABLE projects (
  item_id uuid PRIMARY KEY REFERENCES items (id) ON DELETE CASCADE,
  -- Un niveau de sous-projet suffit (ex. Volte › Chariot de transport).
  parent_project_id uuid REFERENCES projects (item_id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'done')),
  position integer NOT NULL DEFAULT 0,
  completed_at timestamptz,
  CHECK (parent_project_id IS NULL OR parent_project_id <> item_id),
  CHECK ((status = 'done') = (completed_at IS NOT NULL))
);
CREATE INDEX projects_parent ON projects (parent_project_id) WHERE parent_project_id IS NOT NULL;

CREATE TABLE tasks (
  item_id uuid PRIMARY KEY REFERENCES items (id) ON DELETE CASCADE,
  project_id uuid REFERENCES projects (item_id) ON DELETE SET NULL,
  -- Sous-tâche : supprimer la tâche parente supprime ses sous-tâches.
  parent_task_id uuid REFERENCES tasks (item_id) ON DELETE CASCADE,
  category_id text REFERENCES task_categories (id) ON UPDATE CASCADE,
  -- inbox = capturée, pas encore triée ; someday = « un jour peut-être ».
  status text NOT NULL DEFAULT 'todo'
    CHECK (status IN ('inbox', 'todo', 'in_progress', 'waiting', 'someday', 'done', 'cancelled')),
  -- 1 basse, 2 normale, 3 haute, 4 critique. L'urgence affichée se calcule
  -- (échéance × importance, src/domains/tasks/urgency.ts) : elle n'est pas stockée.
  importance smallint NOT NULL DEFAULT 2 CHECK (importance BETWEEN 1 AND 4),
  -- Échéance : un jour, et éventuellement une heure (heure de Bruxelles).
  due_on date,
  due_time time,
  -- « À faire le » : jour choisi pour faire la tâche (glissée dans l'agenda, par exemple).
  planned_on date,
  estimate_minutes integer CHECK (estimate_minutes BETWEEN 1 AND 1440),
  -- Pour la vue « En attente » : de qui ou de quoi on attend la suite.
  waiting_for text CHECK (waiting_for IS NULL OR length(trim(waiting_for)) BETWEEN 1 AND 200),
  -- Rubrique à l'intérieur d'un projet (« Quotidien », « Subside »…).
  heading text CHECK (heading IS NULL OR length(trim(heading)) BETWEEN 1 AND 100),
  -- Récurrence au format RRULE (sous-ensemble validé par src/domains/tasks/recurrence.ts).
  recurrence text CHECK (recurrence IS NULL OR recurrence ~ '^FREQ=(DAILY|WEEKLY|MONTHLY|YEARLY)(;[A-Z]+=[A-Z0-9,]+)*$'),
  -- due : la suivante se cale sur l'échéance prévue ; completion : sur le jour où la tâche est faite.
  recurrence_basis text CHECK (recurrence_basis IN ('due', 'completion')),
  position integer NOT NULL DEFAULT 0,
  completed_at timestamptz,
  CHECK ((status IN ('done', 'cancelled')) = (completed_at IS NOT NULL)),
  CHECK (due_time IS NULL OR due_on IS NOT NULL),
  CHECK (parent_task_id IS NULL OR parent_task_id <> item_id),
  CHECK ((recurrence IS NULL) = (recurrence_basis IS NULL))
);
CREATE INDEX tasks_open_by_status ON tasks (status) WHERE status NOT IN ('done', 'cancelled');
CREATE INDEX tasks_project ON tasks (project_id) WHERE project_id IS NOT NULL;
CREATE INDEX tasks_parent ON tasks (parent_task_id) WHERE parent_task_id IS NOT NULL;
CREATE INDEX tasks_due ON tasks (due_on) WHERE due_on IS NOT NULL AND status NOT IN ('done', 'cancelled');
CREATE INDEX tasks_planned ON tasks (planned_on) WHERE planned_on IS NOT NULL;
CREATE INDEX tasks_completed ON tasks (completed_at DESC) WHERE completed_at IS NOT NULL;

-- Modèles de préparation et de suivi : un événement de l'agenda qui
-- correspond (mot-clé dans le titre, contexte) reçoit ses tâches, une seule fois.
CREATE TABLE task_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
  -- Mots-clés cherchés dans le titre de l'événement (sans tenir compte des accents ni des majuscules).
  match_keywords text[] NOT NULL DEFAULT '{}',
  match_context_id text REFERENCES contexts (id) ON UPDATE CASCADE,
  enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (cardinality(match_keywords) > 0 OR match_context_id IS NOT NULL)
);
CREATE TRIGGER task_templates_updated_at BEFORE UPDATE ON task_templates
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE task_template_steps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  template_id uuid NOT NULL REFERENCES task_templates (id) ON DELETE CASCADE,
  title text NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 200),
  -- Jours par rapport au début de l'événement : -3 = trois jours avant (préparation), +1 = le lendemain (suivi).
  offset_days integer NOT NULL CHECK (offset_days BETWEEN -60 AND 60),
  importance smallint NOT NULL DEFAULT 2 CHECK (importance BETWEEN 1 AND 4),
  position integer NOT NULL DEFAULT 0
);
CREATE INDEX task_template_steps_template ON task_template_steps (template_id, position);

-- Mémoire des modèles déjà appliqués : un modèle ne s'applique qu'une fois par
-- occurrence d'un événement, même si le worker repasse (idempotence).
CREATE TABLE task_template_applications (
  template_id uuid NOT NULL REFERENCES task_templates (id) ON DELETE CASCADE,
  event_item_id uuid NOT NULL REFERENCES items (id) ON DELETE CASCADE,
  occurrence_start timestamptz NOT NULL,
  tasks_created integer NOT NULL DEFAULT 0,
  applied_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (template_id, event_item_id, occurrence_start)
);

-- Modèles fournis : le match de Tigerstorm (plan directeur, « Calendrier
-- Tigerstorm ») et la réunion, coupée par défaut pour ne pas noyer Alex.
WITH match_template AS (
  INSERT INTO task_templates (name, match_keywords, match_context_id, enabled)
  VALUES ('Match Tigerstorm', ARRAY['match'], 'tigerstorm', true)
  RETURNING id
), meeting_template AS (
  INSERT INTO task_templates (name, match_keywords, enabled)
  VALUES ('Réunion', ARRAY['réunion', 'reunion', 'assemblée', 'conseil d''administration'], false)
  RETURNING id
)
INSERT INTO task_template_steps (template_id, title, offset_days, importance, position)
SELECT id, step.title, step.offset_days, step.importance, step.position
  FROM match_template, (VALUES ('Organiser le transport', -3, 3, 10), ('Préparer le matériel', -1, 3, 20), ('Compte rendu du match', 1, 2, 30))
       AS step (title, offset_days, importance, position)
UNION ALL
SELECT id, step.title, step.offset_days, step.importance, step.position
  FROM meeting_template, (VALUES ('Préparer l''ordre du jour', -2, 2, 10), ('Envoyer le compte rendu', 1, 2, 20))
       AS step (title, offset_days, importance, position);

-- Échéances récurrentes (AG des ASBL, registre UBO, assurances, licences…) :
-- SYLAS crée la tâche `lead_days` jours avant chaque échéance. Aucune date
-- légale n'est inventée : Alex saisit lui-même la première échéance.
CREATE TABLE recurring_deadlines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 200),
  notes text CHECK (notes IS NULL OR length(notes) <= 2000),
  context_id text REFERENCES contexts (id) ON UPDATE CASCADE,
  category_id text REFERENCES task_categories (id) ON UPDATE CASCADE,
  first_due_on date NOT NULL,
  recurrence text NOT NULL CHECK (recurrence ~ '^FREQ=(DAILY|WEEKLY|MONTHLY|YEARLY)(;[A-Z]+=[A-Z0-9,]+)*$'),
  lead_days integer NOT NULL DEFAULT 21 CHECK (lead_days BETWEEN 0 AND 365),
  importance smallint NOT NULL DEFAULT 3 CHECK (importance BETWEEN 1 AND 4),
  enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER recurring_deadlines_updated_at BEFORE UPDATE ON recurring_deadlines
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE recurring_deadline_tasks (
  deadline_id uuid NOT NULL REFERENCES recurring_deadlines (id) ON DELETE CASCADE,
  due_on date NOT NULL,
  task_item_id uuid REFERENCES items (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (deadline_id, due_on)
);

-- Jetons de capture (Raccourcis iOS, « Dis Siri, note dans SYLAS ») : seule
-- l'empreinte SHA-256 est gardée ; le jeton n'est affiché qu'une fois.
CREATE TABLE capture_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  label text NOT NULL CHECK (length(trim(label)) BETWEEN 1 AND 60),
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  -- Quatre derniers caractères, pour reconnaître le jeton dans la liste.
  token_hint text NOT NULL CHECK (length(token_hint) = 4),
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
