-- Importer des courses (29/12/2026) : une séance ou une trace peut venir d'un fichier déposé par Alex
-- (.gpx, .tcx, .fit exporté de Strava, d'une montre…). Ce sont ses propres fichiers, gardés sans limite de durée.
ALTER TABLE workouts DROP CONSTRAINT workouts_source_check;
ALTER TABLE workouts ADD CONSTRAINT workouts_source_check CHECK (source IN ('apple_health', 'basic_fit', 'manual', 'strava_archive', 'file'));
ALTER TABLE workout_tracks DROP CONSTRAINT workout_tracks_source_check;
ALTER TABLE workout_tracks ADD CONSTRAINT workout_tracks_source_check CHECK (source IN ('strava_archive', 'apple_health', 'file'));
