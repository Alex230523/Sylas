-- 0044_periodes_de_flow.sql
-- Pourquoi cette migration : les périodes de flow (demande d'Alex du
-- 17 décembre 2026). Un bloc récurrent de travail concentré (« mardi et
-- jeudi, 9 h–11 h 30 ») qui reste dans SYLAS : il n'est pas un rendez-vous,
-- ne part pas vers Apple Calendar et ne compte pas comme « déjà pris ».
-- Alex y range des tâches à la main, ou SYLAS lui en propose (À valider).
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué.

CREATE TABLE flow_blocks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  label text NOT NULL CHECK (length(trim(label)) BETWEEN 1 AND 80),
  -- Jours ISO : 1 lundi … 7 dimanche.
  weekdays smallint[] NOT NULL CHECK (cardinality(weekdays) BETWEEN 1 AND 7 AND weekdays <@ ARRAY[1, 2, 3, 4, 5, 6, 7]::smallint[]),
  start_time time NOT NULL,
  end_time time NOT NULL CHECK (end_time > start_time),
  context_id text REFERENCES contexts (id) ON DELETE SET NULL,
  -- SYLAS propose des tâches pour remplir la période (Alex valide).
  auto_fill boolean NOT NULL DEFAULT true,
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER flow_blocks_updated_at BEFORE UPDATE ON flow_blocks
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Une tâche rangée dans une période de flow, un jour donné (une seule à la fois).
CREATE TABLE flow_tasks (
  task_item_id uuid PRIMARY KEY REFERENCES tasks (item_id) ON DELETE CASCADE,
  flow_block_id uuid NOT NULL REFERENCES flow_blocks (id) ON DELETE CASCADE,
  on_date date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX flow_tasks_block_date ON flow_tasks (flow_block_id, on_date);
