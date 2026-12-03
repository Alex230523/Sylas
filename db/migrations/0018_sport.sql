-- Lot 05 · Sport (docs/cahier-des-charges/sport.md, src/domains/sport, ADR 0028)
-- et mesures d'Apple Santé (module Santé, ADR 0024).
--
-- Les séances arrivent d'Apple Santé (Health Auto Export, qui POSTE vers
-- SYLAS avec un jeton de capture de portée « sante »), de l'arrivée à la
-- Basic-Fit (Raccourci iOS, portée « sport ») ou d'une saisie. Apple Santé est
-- le journal DURABLE des séances. Strava n'est qu'affiché : ses activités
-- vivent dans un cache de 7 jours au plus (politique de l'API Strava) et ne
-- deviennent jamais des éléments.
--
-- Les mesures (sommeil, VFC, pouls au repos, poids…) sont des données de
-- santé : chiffrées, une valeur par jour et par mesure.

-- Jetons de capture : deux portées de plus (ADR 0015).
ALTER TABLE capture_tokens DROP CONSTRAINT capture_tokens_scope_check;
ALTER TABLE capture_tokens ADD CONSTRAINT capture_tokens_scope_check
  CHECK (scope IN ('capture', 'assistant', 'documents', 'sante', 'sport'));

-- Applications OAuth : Strava rejoint Google et Microsoft (Réglages › Sport).
ALTER TABLE oauth_apps DROP CONSTRAINT oauth_apps_provider_check;
ALTER TABLE oauth_apps ADD CONSTRAINT oauth_apps_provider_check CHECK (provider IN ('google', 'microsoft', 'strava'));
ALTER TABLE oauth_states DROP CONSTRAINT oauth_states_provider_check;
ALTER TABLE oauth_states ADD CONSTRAINT oauth_states_provider_check CHECK (provider IN ('google', 'microsoft', 'strava'));
-- L'identifiant d'une application Strava est un nombre court (6 chiffres) : la limite basse de 8 caractères tombe.
ALTER TABLE oauth_apps DROP CONSTRAINT oauth_apps_client_id_check;
ALTER TABLE oauth_apps ADD CONSTRAINT oauth_apps_client_id_check CHECK (length(client_id) BETWEEN 1 AND 300);

-- Réglages du sport (une ligne).
CREATE TABLE sport_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  -- Jours d'entraînement (1 = lundi … 7 = dimanche) ; vide : pas de jour fixe,
  -- SYLAS annonce seulement la prochaine séance de la rotation.
  training_weekdays smallint[] NOT NULL DEFAULT '{}'
    CHECK (training_weekdays <@ ARRAY[1, 2, 3, 4, 5, 6, 7]::smallint[]),
  -- « Séance adaptée à la forme » : proposer une version allégée après une mauvaise nuit.
  readiness_enabled boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO sport_settings DEFAULT VALUES;
CREATE TRIGGER sport_settings_updated_at BEFORE UPDATE ON sport_settings
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Rotation des séances de salle (A, B, C, D…), dans l'ordre de `position`.
CREATE TABLE sport_routines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  position smallint NOT NULL CHECK (position BETWEEN 1 AND 50),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
  -- Exercices, séries, répétitions : texte libre, une ligne par exercice.
  content text CHECK (content IS NULL OR length(content) <= 4000),
  -- Version allégée proposée les jours de petite forme (sinon : règle générale).
  light_content text CHECK (light_content IS NULL OR length(light_content) <= 2000),
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sport_routines_order ON sport_routines (position, created_at) WHERE archived_at IS NULL;
CREATE TRIGGER sport_routines_updated_at BEFORE UPDATE ON sport_routines
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Matériel suivi : vélos et chaussures. Les kilomètres se COMPTENT sur les
-- séances de SYLAS (Apple Santé), à partir d'un compteur de départ.
CREATE TABLE sport_equipment (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('bike', 'shoes')),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
  -- Kilomètres déjà faits avant que SYLAS ne compte.
  initial_km numeric(9, 1) NOT NULL DEFAULT 0 CHECK (initial_km BETWEEN 0 AND 1000000),
  -- Matériel par défaut : les nouvelles séances de vélo (ou de course) lui sont attribuées.
  is_default boolean NOT NULL DEFAULT false,
  -- Matériel Strava correspondant (compteur de Strava affiché à côté, jamais gardé).
  strava_gear_id text CHECK (strava_gear_id IS NULL OR length(strava_gear_id) <= 40),
  retired_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX sport_equipment_one_default ON sport_equipment (kind) WHERE is_default AND retired_at IS NULL;
CREATE TRIGGER sport_equipment_updated_at BEFORE UPDATE ON sport_equipment
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Une séance par élément `workout`. Données sportives, pas médicales : en clair.
CREATE TABLE workouts (
  item_id uuid PRIMARY KEY REFERENCES items (id) ON DELETE CASCADE,
  -- Sport normalisé (src/domains/sport/format.ts).
  sport text NOT NULL CHECK (sport IN ('running', 'cycling', 'walking', 'hiking', 'swimming', 'strength', 'calisthenics', 'hiit',
                                       'yoga', 'climbing', 'rowing', 'cardio', 'team', 'racket', 'martial', 'winter', 'other')),
  -- Nom d'origine (« Outdoor Run », « Basic-Fit ») ou saisi.
  activity_name text NOT NULL CHECK (length(trim(activity_name)) BETWEEN 1 AND 120),
  source text NOT NULL CHECK (source IN ('apple_health', 'basic_fit', 'manual')),
  -- pending : arrivée à la salle notée, séance pas encore confirmée ; dismissed : arrivée sans séance.
  status text NOT NULL DEFAULT 'done' CHECK (status IN ('done', 'pending', 'dismissed')),
  -- Identifiant de la séance dans Apple Santé (Health Auto Export) : un renvoi ne crée pas de doublon.
  health_workout_id text UNIQUE CHECK (health_workout_id IS NULL OR length(health_workout_id) BETWEEN 1 AND 200),
  started_at timestamptz NOT NULL,
  ended_at timestamptz CHECK (ended_at IS NULL OR ended_at >= started_at),
  duration_seconds integer CHECK (duration_seconds IS NULL OR duration_seconds BETWEEN 0 AND 172800),
  distance_m integer CHECK (distance_m IS NULL OR distance_m BETWEEN 0 AND 2000000),
  active_kcal integer CHECK (active_kcal IS NULL OR active_kcal BETWEEN 0 AND 20000),
  avg_hr smallint CHECK (avg_hr IS NULL OR avg_hr BETWEEN 20 AND 250),
  max_hr smallint CHECK (max_hr IS NULL OR max_hr BETWEEN 20 AND 250),
  elevation_gain_m integer CHECK (elevation_gain_m IS NULL OR elevation_gain_m BETWEEN 0 AND 20000),
  indoor boolean,
  -- Arrivée à la salle (Raccourci « en arrivant ») et lieu annoncé par le Raccourci.
  arrived_at timestamptz,
  place text CHECK (place IS NULL OR length(place) <= 80),
  -- Séance de la rotation faite (la rotation avance sur les séances faites).
  routine_id uuid REFERENCES sport_routines (id) ON DELETE SET NULL,
  light boolean NOT NULL DEFAULT false,
  equipment_id uuid REFERENCES sport_equipment (id) ON DELETE SET NULL,
  -- Ressenti d'Alex (1 = très dur … 5 = facile) et notes.
  feeling smallint CHECK (feeling IS NULL OR feeling BETWEEN 1 AND 5),
  notes text CHECK (notes IS NULL OR length(notes) <= 4000),
  -- Records battus par cette séance au moment où elle est arrivée (distance, allure…).
  record_flags text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX workouts_recent ON workouts (started_at DESC);
CREATE INDEX workouts_pending ON workouts (arrived_at) WHERE status = 'pending';
CREATE INDEX workouts_equipment ON workouts (equipment_id) WHERE equipment_id IS NOT NULL;
CREATE TRIGGER workouts_updated_at BEFORE UPDATE ON workouts
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Entretien du matériel : un intervalle en kilomètres depuis la dernière fois.
CREATE TABLE sport_maintenance (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  equipment_id uuid NOT NULL REFERENCES sport_equipment (id) ON DELETE CASCADE,
  label text NOT NULL CHECK (length(trim(label)) BETWEEN 1 AND 80),
  interval_km integer NOT NULL CHECK (interval_km BETWEEN 50 AND 100000),
  last_done_on date NOT NULL,
  -- Kilomètres du matériel (compte de SYLAS) le jour de la dernière fois.
  last_done_km numeric(9, 1) NOT NULL CHECK (last_done_km >= 0),
  -- Tâche de rappel ouverte (une seule à la fois).
  task_item_id uuid REFERENCES items (id) ON DELETE SET NULL,
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER sport_maintenance_updated_at BEFORE UPDATE ON sport_maintenance
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Objectifs de sport : un élément `goal` (que le Hall of Fame reprendra) + son détail.
CREATE TABLE sport_goals (
  item_id uuid PRIMARY KEY REFERENCES items (id) ON DELETE CASCADE,
  -- volume : N séances, kilomètres ou heures sur une période ; race : une course datée.
  kind text NOT NULL CHECK (kind IN ('volume', 'race')),
  sport text CHECK (sport IS NULL OR sport IN ('running', 'cycling', 'walking', 'hiking', 'swimming', 'strength', 'calisthenics',
                                                'hiit', 'yoga', 'climbing', 'rowing', 'cardio', 'team', 'racket', 'martial',
                                                'winter', 'other')),
  metric text CHECK (metric IS NULL OR metric IN ('sessions', 'distance', 'duration')),
  -- Cible : séances, kilomètres ou heures selon `metric`.
  target numeric(10, 1) CHECK (target IS NULL OR target > 0),
  starts_on date,
  ends_on date,
  race_on date,
  race_distance_m integer CHECK (race_distance_m IS NULL OR race_distance_m BETWEEN 100 AND 1000000),
  race_target_seconds integer CHECK (race_target_seconds IS NULL OR race_target_seconds BETWEEN 60 AND 604800),
  result_item_id uuid REFERENCES items (id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'achieved', 'abandoned')),
  achieved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (kind = 'volume' AND metric IS NOT NULL AND target IS NOT NULL AND starts_on IS NOT NULL AND ends_on IS NOT NULL AND ends_on >= starts_on)
    OR (kind = 'race' AND race_on IS NOT NULL AND race_distance_m IS NOT NULL)
  )
);
CREATE TRIGGER sport_goals_updated_at BEFORE UPDATE ON sport_goals
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Médailles gagnées (paliers : 100 séances, 1 000 km à vélo…), une fois chacune.
CREATE TABLE sport_medals (
  code text PRIMARY KEY CHECK (code ~ '^[a-z]+-[0-9]+$'),
  earned_at timestamptz NOT NULL DEFAULT now(),
  -- Séance qui a fait franchir le palier.
  item_id uuid REFERENCES items (id) ON DELETE SET NULL
);

-- Compétences de calisthenics : une progression par étapes (tuck, advanced tuck, straddle, full…).
CREATE TABLE sport_skills (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
  steps text[] NOT NULL CHECK (cardinality(steps) BETWEEN 1 AND 20),
  -- Dernière étape maîtrisée (indice dans `steps`), -1 : aucune.
  current_step smallint NOT NULL DEFAULT -1 CHECK (current_step >= -1 AND current_step < cardinality(steps)),
  notes text CHECK (notes IS NULL OR length(notes) <= 2000),
  position smallint NOT NULL DEFAULT 0,
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER sport_skills_updated_at BEFORE UPDATE ON sport_skills
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Date à laquelle chaque étape a été franchie.
CREATE TABLE sport_skill_steps (
  skill_id uuid NOT NULL REFERENCES sport_skills (id) ON DELETE CASCADE,
  step smallint NOT NULL CHECK (step >= 0),
  reached_on date NOT NULL,
  PRIMARY KEY (skill_id, step)
);

-- Forme du jour, calculée par le worker à partir des mesures chiffrées :
-- seulement un niveau et des raisons génériques, jamais un chiffre.
CREATE TABLE sport_readiness (
  day date PRIMARY KEY,
  level text NOT NULL CHECK (level IN ('good', 'fair', 'low', 'unknown')),
  reasons text[] NOT NULL DEFAULT '{}',
  computed_at timestamptz NOT NULL DEFAULT now(),
  -- Version allégée déjà proposée par notification ce jour-là.
  notified_at timestamptz
);

-- Mesures d'Apple Santé, une valeur par jour et par mesure (module Santé, ADR 0024).
-- La valeur (JSON) est chiffrée avec le contexte « health:metric:<id>:value ».
CREATE TABLE health_metrics (
  id uuid PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('sleep', 'hrv', 'resting_hr', 'weight', 'steps', 'mindful', 'active_energy')),
  -- Jour de la mesure (le jour du réveil pour une nuit).
  day date NOT NULL,
  value_encrypted text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (kind, day)
);
CREATE INDEX health_metrics_recent ON health_metrics (kind, day DESC);

-- Réceptions d'Apple Santé (Health Auto Export) : ce qui est arrivé et quand,
-- sans aucun contenu. Gardées 60 jours.
CREATE TABLE apple_health_receipts (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  received_at timestamptz NOT NULL DEFAULT now(),
  -- Nom de l'automatisation dans Health Auto Export (en-tête automation-name).
  automation text CHECK (automation IS NULL OR length(automation) <= 120),
  workouts_created integer NOT NULL DEFAULT 0 CHECK (workouts_created >= 0),
  workouts_updated integer NOT NULL DEFAULT 0 CHECK (workouts_updated >= 0),
  metrics_saved integer NOT NULL DEFAULT 0 CHECK (metrics_saved >= 0),
  ignored integer NOT NULL DEFAULT 0 CHECK (ignored >= 0)
);
CREATE INDEX apple_health_receipts_recent ON apple_health_receipts (received_at DESC);

-- Cache Strava : 7 JOURS AU PLUS (politique de l'API Strava, § 6.2), purgé par
-- le worker ; jamais un élément, jamais chez Claude, affiché à Alex seul.
CREATE TABLE strava_activities (
  id text PRIMARY KEY CHECK (id ~ '^[0-9]{1,30}$'),
  connector_id text NOT NULL REFERENCES connectors (id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(name) <= 300),
  sport_type text NOT NULL CHECK (length(sport_type) <= 60),
  started_at timestamptz NOT NULL,
  distance_m integer,
  moving_seconds integer,
  elevation_gain_m integer,
  kudos integer,
  achievements integer,
  gear_id text CHECK (gear_id IS NULL OR length(gear_id) <= 40),
  fetched_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX strava_activities_fetched ON strava_activities (fetched_at);

CREATE TABLE strava_gear (
  id text PRIMARY KEY CHECK (length(id) BETWEEN 1 AND 40),
  connector_id text NOT NULL REFERENCES connectors (id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('bike', 'shoes')),
  name text NOT NULL CHECK (length(name) <= 200),
  distance_m bigint NOT NULL DEFAULT 0,
  fetched_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX strava_gear_fetched ON strava_gear (fetched_at);
