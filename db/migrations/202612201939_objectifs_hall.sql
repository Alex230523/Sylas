-- Plan unique, étape 43 : objectifs datés avec épreuve, étapes, résultat
-- confirmé, et inscription au Hall of Fame sur option (désactivée par défaut).

-- L'épreuve (« 20 km de Bruxelles ») : le titre reste l'objectif d'Alex.
ALTER TABLE sport_goals ADD COLUMN event_name text CHECK (event_name IS NULL OR length(trim(event_name)) BETWEEN 1 AND 120);
-- Inscrire le résultat confirmé au Hall of Fame : non par défaut. Jusqu'ici
-- tout objectif atteint devenait un trophée ; les trophées déjà gagnés
-- restent, cette colonne ne décide que des prochains.
ALTER TABLE sport_goals ADD COLUMN hall_of_fame boolean NOT NULL DEFAULT false;
-- Le résultat confirmé par Alex : le temps officiel (la montre peut différer).
ALTER TABLE sport_goals ADD COLUMN result_confirmed_at timestamptz;
ALTER TABLE sport_goals ADD COLUMN result_seconds integer CHECK (result_seconds IS NULL OR result_seconds BETWEEN 1 AND 604800);

-- Les étapes d'une préparation : un repère daté (« courir 15 km »), atteint
-- seul par une séance d'au moins cette distance, ou coché par Alex.
CREATE TABLE sport_goal_steps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  goal_id uuid NOT NULL REFERENCES sport_goals (item_id) ON DELETE CASCADE,
  position smallint NOT NULL CHECK (position BETWEEN 1 AND 20),
  label text NOT NULL CHECK (length(trim(label)) BETWEEN 1 AND 120),
  due_on date,
  distance_m integer CHECK (distance_m IS NULL OR distance_m BETWEEN 100 AND 1000000),
  -- Cochée par Alex (une étape sans distance, ou atteinte hors de SYLAS).
  done_on date,
  UNIQUE (goal_id, position)
);

-- Ce qui est déjà au Hall of Fame y reste, et l'objectif le dit : option
-- cochée, et résultat tenu pour confirmé (il a été inscrit sous l'ancienne
-- règle). Les trophées retirés comptent aussi : leur code reste pris.
UPDATE sport_goals g
   SET hall_of_fame = true,
       result_confirmed_at = CASE WHEN g.kind = 'race' AND g.status = 'achieved' THEN COALESCE(g.achieved_at, now()) END
 WHERE EXISTS (SELECT 1 FROM trophies t WHERE t.code = 'objectif-sport-' || g.item_id::text);
