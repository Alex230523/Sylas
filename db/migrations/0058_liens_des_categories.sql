-- 0058_liens_des_categories.sql
-- Pourquoi cette migration : plan unique du 18/12/2026, étape 03 (relier
-- Couple, Famille, Amis, Foyer et Vacances à leurs modules et au calendrier).
--
-- 1. Un rendez-vous peut être relié EXPLICITEMENT à une habitude (« Basic-Fit
--    du mardi » → « Salle ») ; la détection par le titre ne reste qu'une
--    suggestion. Le lien vit sur la ligne d'agenda, que la synchronisation
--    réécrit colonne par colonne sans y toucher.
-- 2. Des jours prévus pour une habitude (Salle lundi, mercredi, vendredi),
--    à part de sa fréquence : une habitude « tous les jours » le reste, et sa
--    série ne change pas.
--
-- Numérotée 0058 : 0056 et 0057 sont prises par des pull requests ouvertes
-- (exports Amazon, trajets Uber et Bolt), et le migrateur refuse un numéro en
-- double ; il applique sans souci une migration en attente plus ancienne.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué.

ALTER TABLE calendar_events ADD COLUMN habit_id uuid REFERENCES habits (id) ON DELETE SET NULL;
CREATE INDEX calendar_events_habit ON calendar_events (habit_id) WHERE habit_id IS NOT NULL;

ALTER TABLE habits
  ADD COLUMN planned_weekdays smallint[] NOT NULL DEFAULT '{}'
  CONSTRAINT habits_planned_weekdays_valid CHECK (planned_weekdays <@ ARRAY[1, 2, 3, 4, 5, 6, 7]::smallint[]);
