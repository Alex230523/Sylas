-- Pourquoi cette migration : plan unique du 18/12/2026, étape 23. Une
-- habitude peut se mesurer (« Lire 10 pages », « Méditer 15 min », « Plus
-- d'écran après 23 h ») : la grille distingue alors fait, à moitié (5 pages
-- sur 10), manqué (0 mesuré) et mesure absente (rien de noté ce jour-là).
--
-- `habits.measure` : ce qu'on mesure et la cible configurée par Alex (JSON
-- validé par src/domains/journal/format.ts). Vide : une habitude à cocher,
-- comme avant.
--
-- `habit_measures` : une valeur par habitude et par jour, notée par Alex
-- (saisie). Les minutes de pleine conscience d'Apple Santé n'y sont PAS
-- recopiées : elles restent chiffrées dans `health_metrics` et ne se lisent
-- qu'après une reconfirmation. L'heure du dernier écran est rangée sur la
-- soirée qu'elle termine, en minutes depuis minuit ce jour-là : 23 h 20 = 1400,
-- 0 h 15 le lendemain = 1455.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué.

ALTER TABLE habits ADD COLUMN measure jsonb CHECK (measure IS NULL OR jsonb_typeof(measure) = 'object');

CREATE TABLE habit_measures (
  habit_id uuid NOT NULL REFERENCES habits (id) ON DELETE CASCADE,
  day date NOT NULL,
  value numeric(8, 2) NOT NULL CHECK (value >= 0 AND value <= 10000),
  source text NOT NULL DEFAULT 'alex' CHECK (source IN ('alex')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (habit_id, day)
);
