-- Plan unique, étape 40 : bibliothèque d'exercices, séances types détaillées,
-- et instantané du modèle sur chaque séance faite.

-- Bibliothèque : un exercice et sa variante (« Développé couché », « prise
-- serrée »). L'équipement « bodyweight » désigne un exercice au poids du corps.
CREATE TABLE sport_exercises (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
  variant text CHECK (variant IS NULL OR length(trim(variant)) BETWEEN 1 AND 80),
  equipment text NOT NULL DEFAULT 'bodyweight' CHECK (equipment IN (
    'bodyweight', 'barbell', 'dumbbell', 'kettlebell', 'machine', 'cable', 'band', 'pullup_bar', 'rings', 'other'
  )),
  -- Codes du catalogue (src/domains/sport/exercises.ts) ; au moins un muscle principal.
  primary_muscles text[] NOT NULL CHECK (cardinality(primary_muscles) BETWEEN 1 AND 6),
  secondary_muscles text[] NOT NULL DEFAULT '{}' CHECK (cardinality(secondary_muscles) <= 10),
  instructions text CHECK (instructions IS NULL OR length(instructions) <= 1000),
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX sport_exercises_name ON sport_exercises (lower(name), lower(coalesce(variant, '')))
  WHERE archived_at IS NULL;
CREATE TRIGGER sport_exercises_updated_at BEFORE UPDATE ON sport_exercises
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Le contenu d'une séance type : un exercice de la bibliothèque, dans l'ordre,
-- avec ses séries, sa cible (répétitions, secondes ou mètres), sa charge, son
-- repos et ses consignes. C'est le MODÈLE : le modifier ne touche à aucune
-- séance faite, qui garde son instantané (workouts.routine_snapshot).
CREATE TABLE sport_routine_exercises (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  routine_id uuid NOT NULL REFERENCES sport_routines (id) ON DELETE CASCADE,
  exercise_id uuid NOT NULL REFERENCES sport_exercises (id) ON DELETE RESTRICT,
  position smallint NOT NULL CHECK (position BETWEEN 1 AND 40),
  sets smallint NOT NULL CHECK (sets BETWEEN 1 AND 20),
  target_unit text NOT NULL DEFAULT 'reps' CHECK (target_unit IN ('reps', 'seconds', 'meters')),
  target_min integer CHECK (target_min IS NULL OR target_min BETWEEN 1 AND 10000),
  target_max integer CHECK (target_max IS NULL OR target_max BETWEEN 1 AND 10000),
  -- Charge : pour un exercice au poids du corps, le lest ajouté (vide : sans lest).
  load numeric(6, 2) CHECK (load IS NULL OR load BETWEEN 0 AND 1000),
  load_unit text NOT NULL DEFAULT 'kg' CHECK (load_unit IN ('kg', 'lb')),
  rest_seconds smallint CHECK (rest_seconds IS NULL OR rest_seconds BETWEEN 0 AND 1800),
  instructions text CHECK (instructions IS NULL OR length(instructions) <= 500),
  CHECK (target_max IS NULL OR target_min IS NULL OR target_max >= target_min),
  UNIQUE (routine_id, position)
);
CREATE INDEX sport_routine_exercises_exercise ON sport_routine_exercises (exercise_id);

-- Ce qu'était la séance type au moment où la séance a été faite : nom,
-- version allégée ou non, exercices. Les séances déjà faites reçoivent le
-- modèle tel qu'il est aujourd'hui (son texte), pour qu'il ne bouge plus.
ALTER TABLE workouts ADD COLUMN routine_snapshot jsonb;
UPDATE workouts w
   SET routine_snapshot = jsonb_build_object(
         'version', 1, 'routineId', r.id, 'name', r.name, 'light', w.light,
         'content', r.content, 'lightContent', r.light_content, 'exercises', '[]'::jsonb)
  FROM sport_routines r
 WHERE r.id = w.routine_id AND w.status = 'done';
