-- Lot 00 · Contextes, éléments et liens universels (ADR 0004).
--
-- Tout ce que SYLAS connaît (tâche, mail, événement, personne, transaction,
-- voyage, note, objet…) est un « élément » : une ligne de `items`. Chaque
-- module métier ajoutera sa propre table dont la clé primaire référence
-- items(id). Les liens entre éléments vivent dans `item_links`, avec de vraies
-- clés étrangères : un lien ne peut jamais pointer dans le vide.

-- Contextes : Perso, Tigerstorm, Powerchair Manager, Prêt, Volte, Homestead, Santé…
CREATE TABLE contexts (
  id text PRIMARY KEY CHECK (id ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  label text NOT NULL CHECK (length(trim(label)) BETWEEN 1 AND 60),
  -- Pastille de couleur (agenda, puces). L'accent cyan reste réservé à l'interface.
  color text NOT NULL CHECK (color ~ '^#[0-9A-Fa-f]{6}$'),
  position integer NOT NULL DEFAULT 0,
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER contexts_updated_at BEFORE UPDATE ON contexts
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

INSERT INTO contexts (id, label, color, position) VALUES
  ('perso', 'Perso', '#7DD3FC', 10),
  ('tigerstorm', 'Tigerstorm', '#F59E0B', 20),
  ('powerchair-manager', 'Powerchair Manager', '#FB923C', 30),
  ('pret', 'Prêt', '#34D399', 40),
  ('volte', 'Volte', '#A78BFA', 50),
  ('homestead', 'Homestead', '#84CC16', 60),
  ('sante', 'Santé', '#F472B6', 70);

CREATE TABLE items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Type d'élément (task, event, mail, person…), catalogue dans src/lib/items/kinds.ts.
  kind text NOT NULL CHECK (kind ~ '^[a-z][a-z_]*$'),
  title text NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 500),
  summary text CHECK (summary IS NULL OR length(summary) <= 5000),
  context_id text REFERENCES contexts (id) ON UPDATE CASCADE,
  -- Origine : « sylas » pour une saisie, sinon l'identifiant du connecteur (icloud, gmail-tigerstorm…).
  source text NOT NULL DEFAULT 'sylas' CHECK (source ~ '^[a-z0-9][a-z0-9:_-]*$'),
  -- Identifiant dans le système d'origine : une synchronisation rejouée ne crée pas de doublon.
  external_id text,
  metadata jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(metadata) = 'object'),
  -- Date « métier » (début d'un événement, date d'une transaction) pour la frise de vie.
  occurred_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  archived_at timestamptz,
  -- Index de recherche calculé par PostgreSQL : le titre pèse plus que le résumé.
  search_vector tsvector GENERATED ALWAYS AS (
    setweight(to_tsvector('sylas_fr', coalesce(title, '')), 'A')
    || setweight(to_tsvector('sylas_fr', coalesce(summary, '')), 'B')
  ) STORED,
  CHECK (external_id IS NULL OR source <> 'sylas')
);
CREATE UNIQUE INDEX items_source_external ON items (source, external_id) WHERE external_id IS NOT NULL;
CREATE INDEX items_kind_recent ON items (kind, updated_at DESC);
CREATE INDEX items_context ON items (context_id) WHERE context_id IS NOT NULL;
CREATE INDEX items_search ON items USING gin (search_vector);
CREATE INDEX items_title_trigram ON items USING gin (f_unaccent(lower(title)) gin_trgm_ops);
CREATE TRIGGER items_updated_at BEFORE UPDATE ON items
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE item_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  from_item_id uuid NOT NULL REFERENCES items (id) ON DELETE CASCADE,
  to_item_id uuid NOT NULL REFERENCES items (id) ON DELETE CASCADE,
  -- Nature du lien (related, prepares, follows_up…), catalogue dans src/lib/items/relations.ts.
  relation text NOT NULL CHECK (relation ~ '^[a-z][a-z_]*$'),
  note text CHECK (note IS NULL OR length(note) <= 500),
  -- Qui a créé le lien : owner, ai, connector:…, automation:…
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (from_item_id <> to_item_id),
  -- « related » est symétrique : on le range toujours dans le même sens pour éviter les doublons A–B / B–A.
  CHECK (relation <> 'related' OR from_item_id < to_item_id),
  UNIQUE (from_item_id, to_item_id, relation)
);
CREATE INDEX item_links_to ON item_links (to_item_id);
