-- Plan unique, étape 42 : modèles de sortie de course et séances planifiées
-- dans l'agenda.

-- Un modèle de sortie : footing, fractionné, tempo ou sortie longue, fait de
-- blocs (durée ou distance, allure, répétitions, récupération). Les blocs
-- sont validés par l'application (src/domains/sport/running.ts) : ils ne
-- servent qu'à cette fiche.
CREATE TABLE sport_run_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('easy', 'intervals', 'tempo', 'long')),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
  blocks jsonb NOT NULL CHECK (jsonb_typeof(blocks) = 'array' AND jsonb_array_length(blocks) BETWEEN 1 AND 20),
  notes text CHECK (notes IS NULL OR length(notes) <= 1000),
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER sport_run_templates_updated_at BEFORE UPDATE ON sport_run_templates
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Une séance planifiée est une séance « planned », reliée à son rendez-vous
-- de l'agenda par le lien « Planifiée dans » (item_links, relation
-- planned_in), comme une tâche glissée dans un créneau. Elle ne compte
-- nulle part tant qu'elle n'est pas faite : toutes les lectures comptent les
-- séances « done ».
ALTER TABLE workouts DROP CONSTRAINT workouts_status_check;
ALTER TABLE workouts ADD CONSTRAINT workouts_status_check CHECK (status IN ('done', 'pending', 'dismissed', 'planned'));
ALTER TABLE workouts ADD COLUMN run_template_id uuid REFERENCES sport_run_templates (id) ON DELETE SET NULL;
-- Ce qu'était le modèle de sortie le jour où la séance a été faite (comme routine_snapshot).
ALTER TABLE workouts ADD COLUMN run_snapshot jsonb;
-- Séances planifiées ensemble (« chaque semaine pendant 4 semaines ») : une série.
ALTER TABLE workouts ADD COLUMN plan_series_id uuid;
CREATE INDEX workouts_planned ON workouts (started_at) WHERE status = 'planned';
