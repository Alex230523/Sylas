-- Pourquoi cette migration : plan unique du 18/12/2026, étape 15. « Garder
-- les deux cette fois » : Alex accepte qu'UNE paire précise d'occurrences se
-- chevauche (la salle de 18 h à 19 h et l'appel au garagiste de 18 h 20).
--
-- Une occurrence est désignée par sa sorte, son élément et ses deux heures
-- (`event:<id>@<début>/<fin>`) : si l'une change d'heure, la paire ne
-- correspond plus et l'alerte revient. Aucun titre n'est gardé ici.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué.

CREATE TABLE overlap_acceptances (
  pair_key text PRIMARY KEY CHECK (length(pair_key) BETWEEN 10 AND 400),
  first_key text NOT NULL,
  second_key text NOT NULL,
  accepted_at timestamptz NOT NULL DEFAULT now(),
  CHECK (first_key < second_key),
  CHECK (pair_key = first_key || '|' || second_key)
);
