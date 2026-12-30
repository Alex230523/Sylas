-- 202612292115_documents_rangement.sql
-- Pourquoi cette migration : demande d'Alex du 29/12/2026 : pousser la lecture
-- des documents. Un document se range par projet (la casquette, déjà là) et,
-- dedans, par sous-dossier ; Claude propose le rangement, la catégorie et les
-- personnes citées ; Alex valide avant toute écriture.
--   - documents.folder : le sous-dossier choisi (propre à SYLAS, coffre comme Paperless).
--   - document_insights.suggested_* : ce que Claude propose, pas encore appliqué.
--   - document_insights.people_enc : les personnes citées, JSON chiffré
--     (contexte document:<id>:people) : des noms et des coordonnées.
-- Aucun accord au rôle des proches : ces tables restent à Alex.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

ALTER TABLE documents
  ADD COLUMN folder text CHECK (folder IS NULL OR (length(folder) BETWEEN 1 AND 60 AND folder = btrim(folder)));
-- La liste des dossiers d'un projet et le filtre « ce dossier ».
CREATE INDEX documents_folder ON documents (folder) WHERE folder IS NOT NULL;

ALTER TABLE document_insights
  ADD COLUMN suggested_category text,
  ADD COLUMN suggested_context_id text REFERENCES contexts (id) ON DELETE SET NULL,
  ADD COLUMN suggested_folder text CHECK (suggested_folder IS NULL OR length(suggested_folder) BETWEEN 1 AND 60),
  ADD COLUMN people_enc text;
-- Retirer un projet ne doit pas parcourir toute la table (clé étrangère).
CREATE INDEX document_insights_suggested_context ON document_insights (suggested_context_id) WHERE suggested_context_id IS NOT NULL;
