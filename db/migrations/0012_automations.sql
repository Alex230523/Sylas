-- Lot 02 · Centre d'automatisations (docs/cahier-des-charges/automatisations.md,
-- src/automations, ADR 0020).
--
-- Chaque automatisation devient une règle « quand… alors… » visible, avec un
-- interrupteur, un journal d'exécution et un bouton « Tester ». Les règles
-- fournies par SYLAS (builtin) ont leur code dans src/automations ; la base ne
-- garde que leur interrupteur et leur horaire. Les règles d'Alex sont entièrement
-- décrites par `definition` (schéma Zod dans src/automations/rules.ts).
CREATE TABLE automation_rules (
  id text PRIMARY KEY CHECK (id ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  builtin boolean NOT NULL,
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 120),
  description text NOT NULL DEFAULT '' CHECK (length(description) <= 1000),
  -- Règle d'Alex : déclencheur et action. Règle fournie : vide.
  definition jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(definition) = 'object'),
  -- Horaire choisi par Alex pour une règle programmée (sinon celui du code).
  schedule jsonb CHECK (schedule IS NULL OR jsonb_typeof(schedule) = 'object'),
  enabled boolean NOT NULL DEFAULT true,
  -- Prochain passage d'une règle programmée (calculé à l'heure de Bruxelles).
  next_run_at timestamptz,
  -- « Lancer maintenant » demandé par Alex : le worker la prend dans la minute.
  run_requested_at timestamptz,
  last_run_at timestamptz,
  last_status text CHECK (last_status IN ('ok', 'error', 'skipped')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (builtin OR definition <> '{}'::jsonb)
);
CREATE TRIGGER automation_rules_updated_at BEFORE UPDATE ON automation_rules
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Journal d'exécution : une ligne par passage d'une règle (ou par essai « Tester »).
CREATE TABLE automation_runs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  rule_id text NOT NULL REFERENCES automation_rules (id) ON DELETE CASCADE,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  status text NOT NULL CHECK (status IN ('ok', 'error', 'skipped')),
  -- Essai à blanc (« Tester ») : la règle a décrit ce qu'elle ferait, sans rien modifier.
  dry_run boolean NOT NULL DEFAULT false,
  trigger text NOT NULL CHECK (trigger IN ('event', 'schedule', 'manual', 'test')),
  -- Événement du journal qui a déclenché la règle.
  event_id bigint,
  -- Ce qui s'est passé en une phrase (« 3 tâches créées »), sans contenu sensible.
  summary text CHECK (summary IS NULL OR length(summary) <= 500),
  error text CHECK (error IS NULL OR length(error) <= 300),
  -- Éléments créés ou touchés par ce passage.
  item_ids uuid[] NOT NULL DEFAULT '{}'
);
CREATE INDEX automation_runs_rule ON automation_runs (rule_id, started_at DESC);
-- Le journal d'événements peut être relu (« au moins une fois ») : une règle ne
-- s'applique qu'une fois à un même événement.
CREATE UNIQUE INDEX automation_runs_once_per_event ON automation_runs (rule_id, event_id)
  WHERE event_id IS NOT NULL AND NOT dry_run;
