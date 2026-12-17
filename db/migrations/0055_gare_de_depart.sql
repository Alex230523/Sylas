-- 0055_gare_de_depart.sql
-- Pourquoi cette migration : lot 20, paquet « Pratique ». Pour proposer les
-- trains vers un rendez-vous de l'agenda, SYLAS doit savoir d'où Alex part
-- d'habitude : sa gare de départ (une seule ligne). La gare d'arrivée est
-- reconnue dans le lieu du rendez-vous ; rien des horaires n'est gardé.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué.

CREATE TABLE train_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  home_station_id text NOT NULL CHECK (home_station_id ~ '^BE\.NMBS\.[0-9]{9}$'),
  home_station_name text NOT NULL CHECK (length(home_station_name) BETWEEN 1 AND 100),
  updated_at timestamptz NOT NULL DEFAULT now()
);
