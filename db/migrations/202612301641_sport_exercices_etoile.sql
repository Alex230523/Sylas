-- Étoile sur un exercice de la bibliothèque (demande d'Alex du 30/12/2026) : beaucoup d'exercices ont été
-- ajoutés qu'il ne connaît pas encore. L'étoile marque ceux qu'il connaît ; ils passent en premier dans la
-- bibliothèque et dans les listes où l'on choisit un exercice. Rien d'autre n'en dépend.
ALTER TABLE sport_exercises ADD COLUMN starred boolean NOT NULL DEFAULT false;
