-- 202612301303_sport_pointages.sql
-- Pourquoi cette migration : demande d'Alex du 30/12/2026 : son automatisation
-- iPhone prévient SYLAS à chaque ouverture de l'application Basic-Fit. Jusqu'ici
-- seule la première comptait (l'arrivée). On garde maintenant l'heure de chaque
-- passage d'une même visite : le temps entre le premier et le dernier donne une
-- durée estimée, proposée à la confirmation de la séance.
-- Une heure par ligne, rien d'autre : ni lieu, ni contenu.
-- Aucun accord au rôle des proches : cette table reste à Alex.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

CREATE TABLE workout_checkins (
  workout_id uuid NOT NULL REFERENCES workouts (item_id) ON DELETE CASCADE,
  at timestamptz NOT NULL,
  PRIMARY KEY (workout_id, at)
);
