-- Lot 05 · Journal et habitudes (docs/cahier-des-charges/journal.md, src/domains/journal, ADR 0029).
--
-- Les habitudes se cochent chaque jour (à la main, ou seules depuis une séance,
-- une nuit, des pas, de la pleine conscience) ; le Habits Tracker de Notion
-- s'importe une fois (scripts/import-notion.ts --habitudes). Le journal du soir
-- est un élément `journal_entry` par jour : SYLAS y photographie la journée
-- (rendez-vous, séances, tâches faites, habitudes), Alex écrit et note son
-- humeur. Le texte et la photographie de la journée sont CHIFFRÉS.

CREATE TABLE habits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
  position smallint NOT NULL DEFAULT 0,
  -- daily : chaque jour ; weekdays : certains jours (1 = lundi … 7 = dimanche) ; weekly : N fois par semaine.
  frequency text NOT NULL DEFAULT 'daily' CHECK (frequency IN ('daily', 'weekdays', 'weekly')),
  weekdays smallint[] NOT NULL DEFAULT '{}' CHECK (weekdays <@ ARRAY[1, 2, 3, 4, 5, 6, 7]::smallint[]),
  times_per_week smallint CHECK (times_per_week IS NULL OR times_per_week BETWEEN 1 AND 7),
  -- Coche automatique (séance, nuit, pas, pleine conscience) : src/domains/journal/format.ts.
  auto_rule jsonb CHECK (auto_rule IS NULL OR jsonb_typeof(auto_rule) = 'object'),
  -- Habitude importée de Notion : identifiant de la source et de la case à cocher (import rejouable).
  source text NOT NULL DEFAULT 'sylas' CHECK (source IN ('sylas', 'notion')),
  external_id text UNIQUE CHECK (external_id IS NULL OR length(external_id) <= 200),
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((frequency = 'weekdays') = (cardinality(weekdays) > 0)),
  CHECK ((frequency = 'weekly') = (times_per_week IS NOT NULL)),
  CHECK ((source = 'notion') = (external_id IS NOT NULL))
);
CREATE INDEX habits_active ON habits (position, created_at) WHERE archived_at IS NULL;
CREATE TRIGGER habits_updated_at BEFORE UPDATE ON habits
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Une coche par habitude et par jour. done = false : décochée exprès (une
-- coche automatique ne revient pas sur un choix d'Alex).
CREATE TABLE habit_checks (
  habit_id uuid NOT NULL REFERENCES habits (id) ON DELETE CASCADE,
  day date NOT NULL,
  done boolean NOT NULL,
  source text NOT NULL CHECK (source IN ('alex', 'auto', 'notion')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (habit_id, day)
);
CREATE INDEX habit_checks_day ON habit_checks (day);

-- Une entrée de journal par jour.
CREATE TABLE journal_entries (
  item_id uuid PRIMARY KEY REFERENCES items (id) ON DELETE CASCADE,
  day date NOT NULL UNIQUE,
  -- Humeur, 1 (mauvaise) à 5 (excellente).
  mood smallint CHECK (mood IS NULL OR mood BETWEEN 1 AND 5),
  -- Texte d'Alex, chiffré (contexte « journal:entry:<item_id>:text »).
  text_encrypted text,
  -- La journée photographiée par SYLAS (JSON), chiffrée (« journal:entry:<item_id>:facts »).
  facts_encrypted text,
  facts_at timestamptz,
  -- Première fois qu'Alex a écrit ou noté son humeur (le rappel du soir ne vient plus).
  written_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER journal_entries_updated_at BEFORE UPDATE ON journal_entries
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
