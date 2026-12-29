-- 202612291944_objectifs_bilans.sql
-- Pourquoi cette migration : Objectifs › Pilotage (ADR 0078), réponse d'Alex
-- du 29/12/2026 : un « bilan régulier ». Un bilan est celui d'un mois : ce
-- qu'Alex en retient, et la photo des objectifs ce jour-là (combien en cours,
-- en avance, en retard…), pour voir l'évolution d'un mois à l'autre. La
-- prochaine action d'un objectif est une tâche reliée : aucune table pour elle.
-- Aucun accord au rôle des proches : la table reste à Alex.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

CREATE TABLE objective_reviews (
  -- Premier jour du mois du bilan : un seul bilan par mois.
  month date PRIMARY KEY CHECK (extract(day FROM month) = 1),
  note text CHECK (note IS NULL OR char_length(note) <= 5000),
  -- La photo des objectifs au moment du bilan.
  active integer NOT NULL CHECK (active >= 0),
  ahead integer NOT NULL CHECK (ahead >= 0),
  on_track integer NOT NULL CHECK (on_track >= 0),
  behind integer NOT NULL CHECK (behind >= 0),
  late integer NOT NULL CHECK (late >= 0),
  achieved integer NOT NULL CHECK (achieved >= 0),
  reviewed_on date NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
