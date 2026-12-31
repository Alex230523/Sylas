-- Détail d'une séance gardé à l'import (31/12/2026, « oui » d'Alex) : l'allure kilomètre par kilomètre et le
-- temps passé à chaque fréquence cardiaque. La trace gardée (`workout_tracks`) n'a que des positions, sans
-- heures : ce détail se calcule une fois, quand le fichier ou la route d'Apple Santé est lu, puis reste.
-- Chiffré : la fréquence cardiaque est une donnée de santé (ADR 0024). Aucune position n'y est gardée.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué.
CREATE TABLE workout_details (
  workout_item_id uuid PRIMARY KEY REFERENCES workouts (item_id) ON DELETE CASCADE,
  detail_enc text NOT NULL CHECK (length(detail_enc) <= 200000),
  -- Ce que le détail contient, pour savoir sans déchiffrer s'il vaut la peine d'être remplacé.
  split_count integer NOT NULL CHECK (split_count BETWEEN 0 AND 400),
  has_hr boolean NOT NULL,
  source text NOT NULL CHECK (source IN ('strava_archive', 'apple_health', 'file')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER workout_details_updated_at BEFORE UPDATE ON workout_details
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
