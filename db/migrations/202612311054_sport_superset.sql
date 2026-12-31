-- Superset (maquette des séances validée par Alex le 30/12/2026) : un exercice d'une séance type peut
-- s'enchaîner avec celui qui le précède, sans repos entre les deux. Une case par ligne suffit : deux
-- exercices liés forment une paire, trois de suite un circuit. Sans effet sur la première ligne.
ALTER TABLE sport_routine_exercises ADD COLUMN superset_prev boolean NOT NULL DEFAULT false;
