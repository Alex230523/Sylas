-- Pourquoi cette migration : décision d'Alex du 25/12/2026 (ADR 0062). La
-- fréquence cardiaque au fil de la journée est gardée comme une mesure du jour :
-- le plus bas, la moyenne et le plus haut reçus d'Apple Santé, chiffrés comme
-- les autres valeurs (`value_encrypted`). Une sorte de plus ; rien d'autre ne change.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué.

ALTER TABLE health_metrics DROP CONSTRAINT health_metrics_kind_check;
ALTER TABLE health_metrics ADD CONSTRAINT health_metrics_kind_check
  CHECK (kind IN ('sleep', 'hrv', 'resting_hr', 'weight', 'steps', 'mindful', 'active_energy', 'body_battery', 'vo2max', 'heart_rate'));
