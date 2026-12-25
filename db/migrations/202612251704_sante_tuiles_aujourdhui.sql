-- 202612251704_sante_tuiles_aujourdhui.sql
-- Pourquoi cette migration : décision d'Alex du 25/12/2026. Les tuiles « Santé
-- générale » d'Aujourd'hui ne sont plus six mesures fixes : Alex coche celles
-- qu'il veut voir (six au plus) dans Santé › Mesures. Cette ligne garde son
-- choix : des sortes de mesure seulement (déjà en clair dans `health_metrics`
-- et `health_observations`), jamais une valeur. Par défaut, les six d'avant.
-- Aucun accord au rôle des proches.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

CREATE TABLE health_today_tiles (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  kinds text[] NOT NULL DEFAULT '{vo2max,sleep,resting_hr,hrv,steps,weight}' CHECK (cardinality(kinds) BETWEEN 1 AND 6),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO health_today_tiles (id) VALUES (true);
