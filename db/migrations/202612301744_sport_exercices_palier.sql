-- Palier de progression d'un exercice (demande d'Alex du 30/12/2026) : de combien monter la charge quand
-- tout a été réussi deux séances de suite. Vide : le palier habituel (2,5 kg ou 5 lb). Dans l'unité de
-- la charge de l'exercice ; SYLAS ne convertit rien.
ALTER TABLE sport_exercises ADD COLUMN load_step numeric(6, 2) CHECK (load_step IS NULL OR (load_step > 0 AND load_step <= 100));
