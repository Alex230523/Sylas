-- 0053_lien_linkedin.sql
-- Pourquoi cette migration : lot 20, paquet « Exports ». Alex veut seulement
-- le lien LinkedIn des personnes déjà dans ses contacts : il se saisit sur la
-- fiche, ou se relit dans l'export « Connections » de LinkedIn. Propre au CRM,
-- jamais envoyé à iCloud ; aucun autre contenu de LinkedIn n'est gardé.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué.

ALTER TABLE crm_people ADD COLUMN linkedin_url text
  CHECK (linkedin_url IS NULL OR linkedin_url ~ '^https://www\.linkedin\.com/in/[A-Za-z0-9%_-]{2,100}$');
