-- Objectif réussi (30/12/2026, demande d'Alex) : SYLAS propose de l'inscrire au Hall of Fame. « Plus tard » se
-- retient ici, pour ne pas reposer la question à chaque page ; l'option de la fiche reste disponible.
ALTER TABLE sport_goals ADD COLUMN hall_declined_at timestamptz;
