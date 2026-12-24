-- 202612241458_maison_historique_capteurs.sql
-- Pourquoi cette migration : SYLAS ne garde de la maison que l'état du moment
-- (`home_entities`, relu toutes les 5 minutes) ; les courbes vivent dans Home
-- Assistant. Alex veut l'historique de quelques capteurs d'ambiance qu'il choisit
-- (température, humidité, CO2, particules…), pièce par pièce (ADR 0059).
--
-- Seuls les capteurs CHOISIS sont historisés ; le choix vit dans sa propre table
-- pour survivre à un appareil qui disparaît un moment de Home Assistant. Aucun
-- accord au rôle des proches : ces deux tables ne sont lues que par Alex.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

CREATE TABLE home_sensor_tracking (
  entity_id text PRIMARY KEY CHECK (entity_id ~ '^sensor\.[a-z0-9_]+$' AND length(entity_id) <= 255),
  -- Ce que le capteur mesurait quand Alex l'a choisi : une unité qui change arrête le relevé, elle n'est pas convertie.
  device_class text NOT NULL CHECK (device_class ~ '^[a-z0-9_]{1,40}$'),
  unit text NOT NULL CHECK (length(unit) BETWEEN 1 AND 10),
  -- Nom et pièce au moment du choix, gardés pour l'affichage si l'appareil disparaît de la copie.
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 200),
  room text CHECK (room IS NULL OR length(room) BETWEEN 1 AND 100),
  tracked_since timestamptz NOT NULL DEFAULT now(),
  -- Relevé arrêté par Alex : l'historique reste, plus rien ne s'ajoute.
  stopped_at timestamptz
);

CREATE TABLE home_sensor_readings (
  entity_id text NOT NULL REFERENCES home_sensor_tracking (entity_id) ON DELETE CASCADE,
  -- Début de la tranche de 5 minutes du relevé : un relevé par tranche au plus.
  measured_at timestamptz NOT NULL,
  value double precision NOT NULL CHECK (value = value AND value BETWEEN -1e9 AND 1e9),
  PRIMARY KEY (entity_id, measured_at)
);

-- Durée de garde de l'historique, en jours (réglable de 7 à 730).
ALTER TABLE home_settings ADD COLUMN sensor_history_days integer NOT NULL DEFAULT 90
  CHECK (sensor_history_days BETWEEN 7 AND 730);
