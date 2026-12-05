-- Lot 12 · Bibliothèque en 3D (ADR 0039).
--
-- Chaque livre a sa place exacte — meuble, étagère, rang — dans deux maisons :
-- le logement d'aujourd'hui (« Chez moi », un second plan 3D dessiné avec
-- l'outil du Homestead) et le Homestead (la place prévue).
--
-- - les PARTIES du plan portent leur maison (`site`) ; « Chez moi » a sa
--   propre emprise (`home_plan`), sans relief ni réseaux ;
-- - un MEUBLE est une partie posée dans une pièce, une pièce extérieure ou un
--   kiosque ; ses ÉTAGÈRES ont de vraies dimensions (cm) et peuvent porter un
--   genre (pour le pré-tri) ;
-- - un PLACEMENT dit où est un élément (un livre ; les objets au lot 12B) dans
--   une maison : étagère et rang, de gauche à droite ;
-- - un LIVRE gagne son genre (proposé par Open Library ou Claude, validé par
--   Alex), sa reliure (qui donne sa hauteur), son épaisseur et la couleur de
--   son dos.

-- ── Les deux maisons ────────────────────────────────────────────────

ALTER TABLE homestead_parts ADD COLUMN site text NOT NULL DEFAULT 'homestead' CHECK (site IN ('homestead', 'home'));
-- « Chez moi » ne se planifie pas : pas d'espace du lot 7 (état, budget, étapes).
ALTER TABLE homestead_parts ADD CONSTRAINT homestead_parts_home_unplanned CHECK (site = 'homestead' OR space_id IS NULL);
CREATE INDEX homestead_parts_site ON homestead_parts (site) WHERE archived_at IS NULL;

ALTER TABLE homestead_parts DROP CONSTRAINT homestead_parts_kind_check;
ALTER TABLE homestead_parts ADD CONSTRAINT homestead_parts_kind_check CHECK (kind IN (
  'building', 'room', 'outdoor_room', 'kiosk', 'pergola', 'terrace', 'path',
  'garden_bed', 'greenhouse', 'orchard', 'tree', 'hedge', 'coop',
  'pool', 'pond', 'fountain', 'well', 'tank', 'water_treatment',
  'solar', 'battery', 'compost', 'other', 'furniture'));
-- Une pièce appartient à un bâtiment ; un meuble à une pièce (ou une pièce extérieure, un kiosque).
ALTER TABLE homestead_parts DROP CONSTRAINT homestead_parts_check;
ALTER TABLE homestead_parts DROP CONSTRAINT homestead_parts_check1;
ALTER TABLE homestead_parts ADD CONSTRAINT homestead_parts_parent_kind CHECK (parent_id IS NULL OR kind IN ('room', 'furniture'));
ALTER TABLE homestead_parts ADD CONSTRAINT homestead_parts_child_has_parent CHECK (kind NOT IN ('room', 'furniture') OR parent_id IS NOT NULL);

-- L'emprise de « Chez moi » (le logement d'aujourd'hui) : un rectangle, en mètres.
CREATE TABLE home_plan (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  width_m numeric(6, 1) NOT NULL DEFAULT 20 CHECK (width_m BETWEEN 4 AND 200),
  depth_m numeric(6, 1) NOT NULL DEFAULT 14 CHECK (depth_m BETWEEN 4 AND 200),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO home_plan DEFAULT VALUES;

-- ── Étagères ────────────────────────────────────────────────────────

-- Une case d'un meuble : colonne (de gauche à droite) et rangée (du haut vers le bas).
CREATE TABLE furniture_shelves (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  part_id uuid NOT NULL REFERENCES homestead_parts (id) ON DELETE CASCADE,
  col smallint NOT NULL CHECK (col BETWEEN 0 AND 11),
  row smallint NOT NULL CHECK (row BETWEEN 0 AND 19),
  -- Dimensions utiles, en centimètres.
  width_cm numeric(5, 1) NOT NULL CHECK (width_cm BETWEEN 5 AND 600),
  height_cm numeric(5, 1) NOT NULL CHECK (height_cm BETWEEN 5 AND 300),
  depth_cm numeric(5, 1) NOT NULL CHECK (depth_cm BETWEEN 5 AND 200),
  -- Le genre que cette étagère accueille (pré-tri) ; vide : libre.
  genre text CHECK (genre IS NULL OR genre IN (
    'novel', 'crime', 'sf', 'classic', 'poetry', 'history', 'philosophy', 'science', 'society', 'biography',
    'art', 'cooking', 'travel', 'nature', 'practical', 'wellbeing', 'spirituality', 'comics', 'youth', 'reference', 'other')),
  UNIQUE (part_id, col, row)
);

-- ── Placements ──────────────────────────────────────────────────────

-- Où est un élément dans une maison : une place aujourd'hui (« home »), une place prévue (« homestead »).
CREATE TABLE placements (
  item_id uuid NOT NULL REFERENCES items (id) ON DELETE CASCADE,
  site text NOT NULL CHECK (site IN ('homestead', 'home')),
  -- Une étagère qui disparaît (meuble redécoupé ou retiré) rend ses livres « à ranger ».
  shelf_id uuid NOT NULL REFERENCES furniture_shelves (id) ON DELETE CASCADE,
  -- Rang de gauche à droite (0, 1, 2…), sans trou.
  position integer NOT NULL CHECK (position BETWEEN 0 AND 9999),
  placed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (item_id, site)
);
CREATE INDEX placements_shelf ON placements (shelf_id, position);

-- ── Livres : genre, reliure, dos ────────────────────────────────────

ALTER TABLE books
  ADD COLUMN genre text CHECK (genre IS NULL OR genre IN (
    'novel', 'crime', 'sf', 'classic', 'poetry', 'history', 'philosophy', 'science', 'society', 'biography',
    'art', 'cooking', 'travel', 'nature', 'practical', 'wellbeing', 'spirituality', 'comics', 'youth', 'reference', 'other')),
  -- Proposition de genre à valider (Open Library d'abord, Claude si c'est flou).
  ADD COLUMN genre_proposal text CHECK (genre_proposal IS NULL OR genre_proposal IN (
    'novel', 'crime', 'sf', 'classic', 'poetry', 'history', 'philosophy', 'science', 'society', 'biography',
    'art', 'cooking', 'travel', 'nature', 'practical', 'wellbeing', 'spirituality', 'comics', 'youth', 'reference', 'other')),
  ADD COLUMN genre_source text CHECK (genre_source IS NULL OR genre_source IN ('openlibrary', 'claude')),
  ADD COLUMN genre_attempts smallint NOT NULL DEFAULT 0 CHECK (genre_attempts BETWEEN 0 AND 10),
  -- Sujets d'Open Library (vide : demandés, aucun ; NULL : pas encore demandés).
  ADD COLUMN subjects text[] CHECK (subjects IS NULL OR cardinality(subjects) <= 30),
  ADD COLUMN binding text NOT NULL DEFAULT 'paperback' CHECK (binding IN ('pocket', 'paperback', 'hardcover', 'large', 'comic')),
  -- Mesures saisies par Alex ; sinon estimées (hauteur d'après la reliure, épaisseur d'après les pages).
  ADD COLUMN height_cm numeric(4, 1) CHECK (height_cm IS NULL OR height_cm BETWEEN 5 AND 80),
  ADD COLUMN thickness_mm numeric(5, 1) CHECK (thickness_mm IS NULL OR thickness_mm BETWEEN 1 AND 300),
  -- Couleur du dos, tirée de la couverture par le navigateur (une fois).
  ADD COLUMN spine_color text CHECK (spine_color IS NULL OR spine_color ~ '^#[0-9a-f]{6}$');

-- Le plan (et le meuble) gagne une fenêtre « Rangement ».
ALTER TABLE homestead_windows DROP CONSTRAINT homestead_windows_pane_check;
ALTER TABLE homestead_windows ADD CONSTRAINT homestead_windows_pane_check
  CHECK (pane IN ('overview', 'energy', 'care', 'actions', 'todo', 'budget', 'plants', 'water', 'finds', 'storage'));
