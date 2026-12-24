-- 202612241017_mails_important_suggestions.sql
-- Pourquoi cette migration : Communication V7, M5 (étape 11B). SYLAS suggère « Important » avec ses motifs ; Alex valide
-- (l'étoile) ou ignore. Seul le refus se garde, avec les motifs déjà écartés : la même suggestion ne revient pas, un
-- motif nouveau (une autre échéance, par exemple) peut en faire une autre.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

CREATE TABLE mail_important_dismissals (
  connector_id text NOT NULL REFERENCES connectors (id) ON DELETE CASCADE,
  thread_key text NOT NULL CHECK (length(thread_key) BETWEEN 1 AND 500),
  -- Des clés, jamais un contenu : « urgent », « reply », « action », « due:2026-12-28 », « person:<id> ».
  signals text[] NOT NULL CHECK (cardinality(signals) BETWEEN 1 AND 200),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (connector_id, thread_key)
);
