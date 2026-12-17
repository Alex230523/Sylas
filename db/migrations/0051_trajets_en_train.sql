-- 0051_trajets_en_train.sql
-- Pourquoi cette migration : lot 20, paquet « Pratique ». Alex prend souvent
-- le train (SNCB) : ses trajets habituels sont gardés ici, et SYLAS montre les
-- prochains trains et les perturbations de chacun, lus chez iRail (API ouverte,
-- sans compte). Rien d'autre n'est gardé : les horaires sont relus à la demande.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué.

CREATE TABLE train_routes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  label text CHECK (label IS NULL OR length(label) BETWEEN 1 AND 60),
  -- Identifiants des gares chez iRail (BE.NMBS.008812005) et leur nom, pour l'affichage.
  from_station_id text NOT NULL CHECK (from_station_id ~ '^BE\.NMBS\.[0-9]{9}$'),
  from_name text NOT NULL CHECK (length(from_name) BETWEEN 1 AND 100),
  to_station_id text NOT NULL CHECK (to_station_id ~ '^BE\.NMBS\.[0-9]{9}$'),
  to_name text NOT NULL CHECK (length(to_name) BETWEEN 1 AND 100),
  position integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (from_station_id <> to_station_id),
  UNIQUE (from_station_id, to_station_id)
);
