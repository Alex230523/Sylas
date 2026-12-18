-- Pourquoi cette migration : plan unique du 18/12/2026, étape 12. Le bloc
-- « Santé générale » d'Aujourd'hui montre la VO2 max d'Apple Santé, que SYLAS
-- ne recevait pas encore. Une sorte de mesure de plus, chiffrée comme les
-- autres (`value_encrypted`) ; rien d'autre ne change.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué.

ALTER TABLE health_metrics DROP CONSTRAINT health_metrics_kind_check;
ALTER TABLE health_metrics ADD CONSTRAINT health_metrics_kind_check
  CHECK (kind IN ('sleep', 'hrv', 'resting_hr', 'weight', 'steps', 'mindful', 'active_energy', 'body_battery', 'vo2max'));
