-- 202701011243_messages_sourdine.sql
-- Pourquoi cette migration : une conversation « en sourdine » (l'inverse d'un favori, demande d'Alex du 1er janvier
-- 2027) se lit normalement mais n'apparaît plus dans les résumés, Aujourd'hui, les alertes ni les compteurs.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

ALTER TABLE message_threads ADD COLUMN muted_at timestamptz;
