-- Un voyage peut être un trek (31/12/2026, décision d'Alex : la préparation d'un trek se fait dans Voyages,
-- pas dans Sport). Le drapeau sert à deux choses : la checklist type reçoit une liste de sac de randonnée,
-- et Sport › Treks montre le prochain trek avec sa préparation. Faux pour tous les voyages existants.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué.
ALTER TABLE trips ADD COLUMN trek boolean NOT NULL DEFAULT false;
