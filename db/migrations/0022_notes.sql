-- Lot 07 · Notes (docs/cahier-des-charges/notes.md, src/domains/notes, ADR 0032).
--
-- Une note est un élément `note` dont le corps est un document à blocs
-- (format JSON de l'éditeur TipTap/ProseMirror, validé par le cœur). Le texte
-- brut en est tiré à chaque écriture : il sert à la recherche plein texte, au
-- résumé de l'élément et aux empreintes de la recherche « par le sens ».
-- Les [[liens]] d'une note sont des liens `mentions` (item_links) tenus à jour
-- à chaque enregistrement ; les rétroliens sont les liens qui arrivent.
--
-- Les notes ne sont PAS chiffrées : on doit pouvoir les chercher. Ce qui est
-- intime va dans le Journal (chiffré, lot 5) ; ce qui touche à la santé, dans
-- le module Santé.

-- Jetons de capture : la portée « notes » (mémo vocal du Raccourci iOS).
ALTER TABLE capture_tokens DROP CONSTRAINT capture_tokens_scope_check;
ALTER TABLE capture_tokens ADD CONSTRAINT capture_tokens_scope_check
  CHECK (scope IN ('capture', 'assistant', 'documents', 'sante', 'sport', 'notes'));

CREATE TABLE notes (
  item_id uuid PRIMARY KEY REFERENCES items (id) ON DELETE CASCADE,
  -- Document à blocs (type « doc » de ProseMirror) ; 512 Ko au plus.
  body jsonb NOT NULL CHECK (jsonb_typeof(body) = 'object' AND body ->> 'type' = 'doc' AND pg_column_size(body) <= 524288),
  body_text text NOT NULL DEFAULT '' CHECK (length(body_text) <= 200000),
  category text CHECK (category IS NULL OR length(category) BETWEEN 1 AND 60),
  pinned boolean NOT NULL DEFAULT false,
  -- Modèle : une note qui sert de point de départ (Réunion, Lecture…).
  is_template boolean NOT NULL DEFAULT false,
  -- Note de réunion : l'événement de l'agenda (aussi relié par un lien « prepares »).
  event_item_id uuid REFERENCES items (id) ON DELETE SET NULL,
  source text NOT NULL DEFAULT 'sylas' CHECK (source IN ('sylas', 'notion', 'memo')),
  -- Mémo vocal (transcrit sur l'iPhone) : texte reçu, puis compte rendu de Claude.
  memo_text text CHECK (memo_text IS NULL OR length(memo_text) <= 50000),
  memo_status text CHECK (memo_status IS NULL OR memo_status IN ('pending', 'summarized', 'failed')),
  memo_attempts smallint NOT NULL DEFAULT 0 CHECK (memo_attempts BETWEEN 0 AND 10),
  -- Recherche par le sens : empreinte du texte calculée (hash du texte et modèle).
  embedded_hash text CHECK (embedded_hash IS NULL OR embedded_hash ~ '^[0-9a-f]{64}$'),
  embedded_model text CHECK (embedded_model IS NULL OR length(embedded_model) <= 120),
  search_vector tsvector GENERATED ALWAYS AS (to_tsvector('sylas_fr', body_text)) STORED,
  CHECK ((source = 'memo') = (memo_status IS NOT NULL)),
  CHECK (NOT (is_template AND event_item_id IS NOT NULL))
);
CREATE INDEX notes_search ON notes USING gin (search_vector);
CREATE INDEX notes_event ON notes (event_item_id) WHERE event_item_id IS NOT NULL;
CREATE INDEX notes_memo_pending ON notes (item_id) WHERE memo_status = 'pending';

-- Les éléments « note » créés avant ce lot (démonstration, imports) reçoivent une fiche vide.
INSERT INTO notes (item_id, body, body_text)
SELECT id,
       jsonb_build_object('type', 'doc', 'content', jsonb_build_array(jsonb_build_object('type', 'paragraph'))),
       coalesce(summary, '')
  FROM items WHERE kind = 'note'
ON CONFLICT DO NOTHING;

-- Recherche par le sens : le texte de chaque note coupé en morceaux, chacun
-- avec son empreinte (vecteur normalisé, calculé par le service local
-- d'empreintes). Un tableau de réels plutôt que le type de pgvector : la base
-- locale de développement n'a pas l'extension, et quelques milliers de
-- morceaux se comparent sans index (ADR 0032).
CREATE TABLE note_chunks (
  item_id uuid NOT NULL REFERENCES notes (item_id) ON DELETE CASCADE,
  chunk smallint NOT NULL CHECK (chunk BETWEEN 0 AND 999),
  text text NOT NULL CHECK (length(text) BETWEEN 1 AND 4000),
  embedding real[] NOT NULL CHECK (array_ndims(embedding) = 1 AND cardinality(embedding) BETWEEN 8 AND 4096),
  model text NOT NULL CHECK (length(model) <= 120),
  PRIMARY KEY (item_id, chunk)
);

-- Produit scalaire de deux vecteurs normalisés (= similarité cosinus).
CREATE FUNCTION sylas_dot(a real[], b real[]) RETURNS double precision
  LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT
  AS $$ SELECT sum(x::double precision * y) FROM unnest(a, b) AS t(x, y) $$;

-- Citations (« Citation du jour », import de la base Citations de Notion) :
-- un élément `quote` chacune.
CREATE TABLE quotes (
  item_id uuid PRIMARY KEY REFERENCES items (id) ON DELETE CASCADE,
  text text NOT NULL CHECK (length(text) BETWEEN 1 AND 2000),
  author text CHECK (author IS NULL OR length(author) <= 200),
  theme text CHECK (theme IS NULL OR length(theme) <= 60),
  language text CHECK (language IS NULL OR language ~ '^[a-z]{2}$')
);
