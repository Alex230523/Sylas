-- 0045_documents_lus_par_claude.sql
-- Pourquoi cette migration : la zone « Déposer » (demande d'Alex du
-- 17 décembre 2026). Un document déposé (un contrat de travail…) est lu par
-- Claude, sans aucun outil : SYLAS garde un résumé et les faits utiles (dates,
-- montants, durées), pour y répondre ensuite dans l'assistant et proposer des
-- tâches. Résumé et faits sont chiffrés comme le document : ils en disent
-- autant que lui.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué.

ALTER TABLE documents ADD COLUMN read_status text CHECK (read_status IN ('done', 'unreadable', 'failed'));

CREATE TABLE document_insights (
  document_item_id uuid PRIMARY KEY REFERENCES documents (item_id) ON DELETE CASCADE,
  -- Résumé en quelques phrases, chiffré (contexte document:<id>:summary).
  summary_enc text NOT NULL,
  -- Faits [{label, value}], JSON chiffré (contexte document:<id>:facts).
  facts_enc text NOT NULL,
  -- Dates lues dans le document, proposées à Alex (rien n'est appliqué sans lui).
  suggested_document_date date,
  suggested_expires_on date,
  pages integer NOT NULL CHECK (pages BETWEEN 1 AND 500),
  prompt_version text NOT NULL,
  read_at timestamptz NOT NULL DEFAULT now()
);
