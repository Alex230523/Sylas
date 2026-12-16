-- 0038_calendriers_partages.sql
-- Pourquoi cette migration : l'espace « Calendrier » des proches (lot 16).
-- Alex choisit les calendriers qu'il partage (par exemple un calendrier
-- « Commun » dans Apple Calendar) ; les proches à qui il ouvre l'espace en
-- voient les événements, en lecture seule. Par défaut, rien n'est partagé.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué.

ALTER TABLE calendars ADD COLUMN shared_with_members boolean NOT NULL DEFAULT false;
