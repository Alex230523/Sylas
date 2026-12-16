-- 0039_streameo_proches.sql
-- Pourquoi cette migration : l'espace « Streameo » des proches (lot 16).
-- Alex relie un profil de Streameo à un proche ; ce proche voit alors, dans
-- SYLAS, sa reprise et son historique — jamais ceux des autres profils.
-- Retirer le proche délie le profil, sans rien effacer de son historique.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué.

ALTER TABLE media_profiles ADD COLUMN member_user_id text REFERENCES "user" (id) ON DELETE SET NULL;
CREATE INDEX media_profiles_member_idx ON media_profiles (member_user_id) WHERE member_user_id IS NOT NULL;
