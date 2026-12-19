-- Pourquoi cette migration : plan unique du 18/12/2026, étape 16. Sur
-- Aujourd'hui, « Laisser » propose deux choses différentes : ignorer la
-- proposition de SYLAS (le chevauchement reste signalé dans la semaine) ou
-- accepter ce chevauchement (overlap_acceptances, étape 15 : il n'est plus
-- signalé du tout). Cette table garde le premier geste.
--
-- Même clé de paire que overlap_acceptances : si l'un des deux rendez-vous
-- change d'heure, la proposition peut revenir. Aucun titre n'est gardé ici.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué.

CREATE TABLE overlap_suggestion_dismissals (
  pair_key text PRIMARY KEY CHECK (length(pair_key) BETWEEN 10 AND 400),
  first_key text NOT NULL,
  second_key text NOT NULL,
  dismissed_at timestamptz NOT NULL DEFAULT now(),
  CHECK (first_key < second_key),
  CHECK (pair_key = first_key || '|' || second_key)
);
