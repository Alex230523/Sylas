-- 202612301747_lecture_papiers_identite.sql
-- Pourquoi cette migration : Alex a choisi (30/12/2026) de laisser Claude lire ses papiers d'identité en PDF, pour
-- que la date d'expiration se propose toute seule. C'est un réglage, éteint par défaut : tant qu'il ne le coche pas,
-- la règle de l'ADR 0052 (« les papiers d'identité ne partent jamais ») reste entière. La santé ne part jamais.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

ALTER TABLE ai_settings ADD COLUMN read_identity_documents boolean NOT NULL DEFAULT false;
