-- 0043_treks.sql
-- Pourquoi cette migration : la section Trek de Sport (demande d'Alex du
-- 17 décembre 2026). Une randonnée garde sa trace GPS (chiffrée : elle dit
-- où Alex habite et où il dort), et plusieurs jours de marche se regroupent
-- en un trek avec ses nuits. Les traces viennent de l'archive Strava d'Alex
-- (ses propres données, pas l'API : ADR 0028, complément) et des séances
-- Apple Santé envoyées avec leur route.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué.

-- Une séance peut venir de l'archive Strava ; son identifiant Strava évite les doublons au rejeu.
ALTER TABLE workouts DROP CONSTRAINT workouts_source_check;
ALTER TABLE workouts ADD CONSTRAINT workouts_source_check CHECK (source IN ('apple_health', 'basic_fit', 'manual', 'strava_archive'));
ALTER TABLE workouts ADD COLUMN strava_activity_id text UNIQUE CHECK (strava_activity_id IS NULL OR strava_activity_id ~ '^\d{1,20}$');
-- Température du jour, telle que la montre ou Strava l'a notée (°C).
ALTER TABLE workouts ADD COLUMN temperature_c numeric(4, 1) CHECK (temperature_c IS NULL OR temperature_c BETWEEN -60 AND 60);

-- Trace d'une séance : points [longitude, latitude, altitude] allégés (2 000 au plus), chiffrés.
CREATE TABLE workout_tracks (
  workout_item_id uuid PRIMARY KEY REFERENCES workouts (item_id) ON DELETE CASCADE,
  points_enc text NOT NULL CHECK (length(points_enc) <= 400000),
  point_count integer NOT NULL CHECK (point_count BETWEEN 2 AND 2000),
  -- D'où vient la trace (un fichier de l'archive Strava ou la route d'Apple Santé).
  source text NOT NULL CHECK (source IN ('strava_archive', 'apple_health')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER workout_tracks_updated_at BEFORE UPDATE ON workout_tracks
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Un trek de plusieurs jours : un élément `trek` (titre, notes, compagnons reliés par « Concerne »)
-- et ses jours, chacun une séance. Une randonnée d'un jour n'a pas besoin de ligne ici.
CREATE TABLE treks (
  item_id uuid PRIMARY KEY REFERENCES items (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE trek_days (
  trek_item_id uuid NOT NULL REFERENCES treks (item_id) ON DELETE CASCADE,
  -- Une séance n'appartient qu'à un trek.
  workout_item_id uuid PRIMARY KEY REFERENCES workouts (item_id) ON DELETE CASCADE,
  position smallint NOT NULL CHECK (position BETWEEN 1 AND 120),
  UNIQUE (trek_item_id, position) DEFERRABLE INITIALLY DEFERRED
);
CREATE INDEX trek_days_trek ON trek_days (trek_item_id);
