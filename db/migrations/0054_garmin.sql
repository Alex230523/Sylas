-- 0054_garmin.sql
-- Pourquoi cette migration : lot 20, « sur demande ». Alex porte une montre
-- Garmin. Le plus gros passe par Apple Santé (Garmin Connect → Apple Santé →
-- Health Auto Export) ; l'API personnelle de Garmin n'apporte que ce
-- qu'Apple Santé ne reçoit pas : la Body Battery et la variabilité cardiaque
-- de la nuit. Pour ne jamais compter deux fois, une mesure garde UNE valeur
-- par jour et dit d'où elle vient ; Garmin passe devant Apple Santé pour ces
-- deux mesures (src/domains/health/metrics.ts).
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué.

ALTER TABLE health_metrics ADD COLUMN source text NOT NULL DEFAULT 'apple_health'
  CHECK (source IN ('apple_health', 'garmin'));

ALTER TABLE health_metrics DROP CONSTRAINT health_metrics_kind_check;
ALTER TABLE health_metrics ADD CONSTRAINT health_metrics_kind_check
  CHECK (kind IN ('sleep', 'hrv', 'resting_hr', 'weight', 'steps', 'mindful', 'active_energy', 'body_battery'));
