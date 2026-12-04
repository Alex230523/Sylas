-- Lot 11 : trouvailles du Homestead (ADR 0038).
--
-- Une trouvaille est un équipement, une idée ou un lien utile pour la maison
-- future : reprise du Notion d'Alex (catalogue de la page « Projet
-- Homestead », base « Éléments - Homestead »), ou ajoutée en un geste (champ
-- unique, partage de l'iPhone, dictée). Elle arrive « à trier » ; SYLAS lit
-- l'aperçu du lien et Claude Haiku propose sa sorte, son thème et son espace ;
-- Alex valide. C'est un élément `homestead_find` : la recherche globale la
-- trouve comme le reste.

CREATE TABLE homestead_finds (
  item_id uuid PRIMARY KEY REFERENCES items (id) ON DELETE CASCADE,
  -- Vide tant que la trouvaille n'est pas triée.
  kind text CHECK (kind IS NULL OR kind IN ('product', 'idea', 'resource')),
  status text NOT NULL DEFAULT 'inbox' CHECK (status IN ('inbox', 'to_review', 'shortlisted', 'chosen', 'rejected', 'owned')),
  theme text CHECK (theme IS NULL OR theme IN (
    'energy', 'water', 'garden', 'climate', 'wellness', 'aquarium', 'pets', 'security',
    'tech', 'decor', 'kitchen', 'building', 'design', 'robotics', 'other')),
  -- Rayon du catalogue (« Batteries — Maison ») : un repère, pas une liste fermée.
  shelf text CHECK (shelf IS NULL OR length(shelf) <= 80),
  -- Le besoin qu'elle sert (élément du lot 7) et l'espace où elle irait.
  element_id uuid REFERENCES homestead_elements (item_id) ON DELETE SET NULL,
  space_id uuid REFERENCES homestead_spaces (item_id) ON DELETE SET NULL,
  url text CHECK (url IS NULL OR (url ~ '^https?://' AND length(url) <= 1000)),
  site text CHECK (site IS NULL OR length(site) <= 120),
  price_cents bigint CHECK (price_cents IS NULL OR price_cents BETWEEN 0 AND 10000000000),
  pros text CHECK (pros IS NULL OR length(pros) <= 2000),
  cons text CHECK (cons IS NULL OR length(cons) <= 2000),
  captured_via text NOT NULL DEFAULT 'app' CHECK (captured_via IN ('app', 'share', 'voice', 'notion')),
  -- Ce qu'Alex a tapé, partagé ou dicté, gardé pour le tri.
  raw_text text CHECK (raw_text IS NULL OR length(raw_text) <= 4000),
  -- Aperçu du lien, lu par le worker (titre, description, image vérifiée).
  preview_status text NOT NULL DEFAULT 'skipped' CHECK (preview_status IN ('pending', 'done', 'failed', 'skipped')),
  preview_attempts smallint NOT NULL DEFAULT 0 CHECK (preview_attempts BETWEEN 0 AND 10),
  preview_title text CHECK (preview_title IS NULL OR length(preview_title) <= 300),
  preview_description text CHECK (preview_description IS NULL OR length(preview_description) <= 1000),
  preview_image bytea CHECK (preview_image IS NULL OR octet_length(preview_image) <= 512000),
  preview_image_type text CHECK (preview_image_type IS NULL OR preview_image_type IN ('image/jpeg', 'image/png', 'image/webp')),
  -- Proposition de rangement de Claude (sorte, thème, espace, titre…), à valider.
  proposal jsonb CHECK (proposal IS NULL OR jsonb_typeof(proposal) = 'object'),
  proposal_status text NOT NULL DEFAULT 'skipped' CHECK (proposal_status IN ('pending', 'done', 'failed', 'skipped')),
  proposal_attempts smallint NOT NULL DEFAULT 0 CHECK (proposal_attempts BETWEEN 0 AND 10),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((preview_image IS NULL) = (preview_image_type IS NULL)),
  CHECK (status = 'inbox' OR kind IS NOT NULL)
);
-- Un même lien partagé deux fois retrouve la trouvaille existante.
CREATE UNIQUE INDEX homestead_finds_url ON homestead_finds (url) WHERE url IS NOT NULL;
CREATE INDEX homestead_finds_inbox ON homestead_finds (created_at) WHERE status = 'inbox';
CREATE INDEX homestead_finds_space ON homestead_finds (space_id) WHERE space_id IS NOT NULL;
CREATE INDEX homestead_finds_element ON homestead_finds (element_id) WHERE element_id IS NOT NULL;
CREATE INDEX homestead_finds_work ON homestead_finds (created_at) WHERE preview_status = 'pending' OR proposal_status = 'pending';

-- ── Terrains : ce que la base Notion « Recherche d'endroit » notait ─────

ALTER TABLE land_listings
  ADD COLUMN country text CHECK (country IS NULL OR length(country) <= 80),
  -- Ce à quoi le lieu résiste (choix d'Alex, pas une analyse).
  ADD COLUMN resilient_to text[] NOT NULL DEFAULT '{}' CHECK (resilient_to <@ ARRAY[
    'flood', 'mudslide', 'drought', 'heatwave', 'wildfire', 'storm', 'clay', 'landslide', 'sea_rise', 'hail']::text[]),
  ADD COLUMN distance text CHECK (distance IS NULL OR length(distance) <= 200),
  ADD COLUMN settlement text CHECK (settlement IS NULL OR settlement IN ('isolated', 'hamlet', 'village', 'town'));

ALTER TABLE land_listings DROP CONSTRAINT land_listings_source_check;
ALTER TABLE land_listings ADD CONSTRAINT land_listings_source_check CHECK (source IN ('manual', 'mail', 'notion'));

-- ── Plan 3D : une fenêtre « Équipements » ───────────────────────────────

ALTER TABLE homestead_windows DROP CONSTRAINT homestead_windows_pane_check;
ALTER TABLE homestead_windows ADD CONSTRAINT homestead_windows_pane_check
  CHECK (pane IN ('overview', 'energy', 'care', 'actions', 'todo', 'budget', 'plants', 'water', 'finds'));

-- ── Jeton « Homestead » pour le partage et la dictée de l'iPhone ────────

ALTER TABLE capture_tokens DROP CONSTRAINT capture_tokens_scope_check;
ALTER TABLE capture_tokens ADD CONSTRAINT capture_tokens_scope_check
  CHECK (scope IN ('capture', 'assistant', 'documents', 'sante', 'sport', 'notes', 'streameo', 'homestead'));
