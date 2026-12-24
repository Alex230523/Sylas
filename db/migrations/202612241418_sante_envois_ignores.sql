-- 202612241418_sante_envois_ignores.sql
-- Pourquoi cette migration : socle des mesures (ADR 0058). Un envoi d'Apple Santé
-- dit combien de points SYLAS n'a pas gardés, pas lesquels : impossible de savoir
-- qu'une mesure cochée dans Health Auto Export arrive sous un nom ou une unité que
-- SYLAS ne connaît pas. Cette colonne garde, par envoi, le nom de la mesure, la
-- raison et un nombre, jamais une valeur. Le nom d'une mesure dit ce qu'Alex suit :
-- le tout est CHIFFRÉ (contexte « health:receipt:<id>:ignored ») et ne se lit que
-- dans la zone santé. Gardé 60 jours comme le reste de la ligne.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

ALTER TABLE apple_health_receipts ADD COLUMN ignored_details_encrypted text;
