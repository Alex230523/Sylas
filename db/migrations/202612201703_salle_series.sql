-- Plan unique, étape 41 : les séries réellement faites pendant une séance de
-- salle. La dernière performance, les records et le volume se CALCULENT sur
-- ces lignes (séries valides seulement) : corriger ou invalider une série
-- suffit à tout recalculer, sans compteur à tenir.
CREATE TABLE sport_sets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workout_id uuid NOT NULL REFERENCES workouts (item_id) ON DELETE CASCADE,
  -- L'exercice et sa variante (une variante est un exercice à part de la bibliothèque).
  exercise_id uuid NOT NULL REFERENCES sport_exercises (id) ON DELETE RESTRICT,
  -- Ordre dans la séance : l'exercice, puis la série.
  exercise_position smallint NOT NULL CHECK (exercise_position BETWEEN 1 AND 40),
  set_number smallint NOT NULL CHECK (set_number BETWEEN 1 AND 50),
  -- Ce qui a été fait, dans l'unité de la cible : répétitions, secondes ou mètres.
  target_unit text NOT NULL DEFAULT 'reps' CHECK (target_unit IN ('reps', 'seconds', 'meters')),
  amount integer NOT NULL CHECK (amount BETWEEN 0 AND 100000),
  -- Charge (lest pour un exercice au poids du corps) ; vide : sans charge.
  load numeric(6, 2) CHECK (load IS NULL OR load BETWEEN 0 AND 1000),
  load_unit text NOT NULL DEFAULT 'kg' CHECK (load_unit IN ('kg', 'lb')),
  -- Une série invalidée (mal comptée, aidée, ratée) reste visible mais ne compte nulle part.
  invalidated_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workout_id, exercise_position, set_number)
);
CREATE INDEX sport_sets_exercise ON sport_sets (exercise_id) WHERE invalidated_at IS NULL;
CREATE TRIGGER sport_sets_updated_at BEFORE UPDATE ON sport_sets
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
