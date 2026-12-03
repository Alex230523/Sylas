-- Lot 07 · Homestead (docs/cahier-des-charges/homestead.md, src/domains/homestead, ADR 0033).
--
-- Le projet d'autonomie, repris de la « Maison future » de Notion :
-- - des ESPACES (base « Rooms ») : poulailler, potager, spa… chacun rattaché à
--   des zones et systèmes d'autonomie (eau, énergie, nourriture, déchets…),
--   avec un état, une priorité, une phase et un budget ;
-- - des ÉLÉMENTS à prévoir (base « Catégories élément ») : citerne, panneaux…
--   avec un coût estimé, rattachés à un ou plusieurs espaces ;
-- - des PLANTES (base « Plantes et arbre ») et leurs mois de semis,
--   plantation et récolte, pour le calendrier potager ;
-- - les ANNONCES DE TERRAIN lues dans les alertes mail des sites immobiliers,
--   notées sur les critères d'Alex.
-- Le financement est fait de transactions des Finances reliées à un espace
-- (lien « part_of »), comme les dépenses d'un voyage.

CREATE TABLE homestead_spaces (
  item_id uuid PRIMARY KEY REFERENCES items (id) ON DELETE CASCADE,
  -- Zones et systèmes (codes de src/domains/homestead/format.ts).
  zones text[] NOT NULL DEFAULT '{}' CHECK (zones <@ ARRAY[
    'eau', 'energie', 'nourriture', 'dechets', 'jardin', 'maison', 'annexe', 'atelier', 'bibliotheque',
    'cinema', 'spa', 'sport', 'entree', 'guest_house']::text[]),
  status text NOT NULL DEFAULT 'idea' CHECK (status IN ('idea', 'planning', 'funding', 'works', 'done')),
  priority text NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high', 'extreme')),
  phase smallint NOT NULL DEFAULT 1 CHECK (phase BETWEEN 1 AND 9),
  budget_cents bigint CHECK (budget_cents IS NULL OR budget_cents BETWEEN 0 AND 10000000000)
);

CREATE TABLE homestead_elements (
  item_id uuid PRIMARY KEY REFERENCES items (id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'idea' CHECK (status IN ('idea', 'chosen', 'bought', 'installed')),
  cost_cents bigint CHECK (cost_cents IS NULL OR cost_cents BETWEEN 0 AND 10000000000),
  url text CHECK (url IS NULL OR (url ~ '^https?://' AND length(url) <= 1000))
);

CREATE TABLE homestead_element_spaces (
  element_id uuid NOT NULL REFERENCES homestead_elements (item_id) ON DELETE CASCADE,
  space_id uuid NOT NULL REFERENCES homestead_spaces (item_id) ON DELETE CASCADE,
  PRIMARY KEY (element_id, space_id)
);
CREATE INDEX homestead_element_spaces_space ON homestead_element_spaces (space_id);

CREATE TABLE plants (
  item_id uuid PRIMARY KEY REFERENCES items (id) ON DELETE CASCADE,
  cycle text CHECK (cycle IS NULL OR cycle IN ('annual', 'biennial', 'perennial', 'tree')),
  difficulty text CHECK (difficulty IS NULL OR difficulty IN ('easy', 'medium', 'hard')),
  status text NOT NULL DEFAULT 'idea' CHECK (status IN ('idea', 'to_buy', 'planted', 'established', 'abandoned')),
  -- Mois (1 à 12) de semis, de plantation et de récolte.
  sow_months smallint[] NOT NULL DEFAULT '{}' CHECK (sow_months <@ ARRAY[1,2,3,4,5,6,7,8,9,10,11,12]::smallint[]),
  plant_months smallint[] NOT NULL DEFAULT '{}' CHECK (plant_months <@ ARRAY[1,2,3,4,5,6,7,8,9,10,11,12]::smallint[]),
  harvest_months smallint[] NOT NULL DEFAULT '{}' CHECK (harvest_months <@ ARRAY[1,2,3,4,5,6,7,8,9,10,11,12]::smallint[]),
  exposure text[] NOT NULL DEFAULT '{}' CHECK (exposure <@ ARRAY['sun', 'half_shade', 'shade']::text[]),
  soil text[] NOT NULL DEFAULT '{}' CHECK (soil <@ ARRAY['rich', 'poor', 'moist', 'dry', 'chalky', 'acid']::text[]),
  hardy_to text[] NOT NULL DEFAULT '{}' CHECK (hardy_to <@ ARRAY['drought', 'heat', 'frost', 'waterlogging', 'disease']::text[]),
  toxic_to text[] NOT NULL DEFAULT '{}' CHECK (toxic_to <@ ARRAY['humans', 'chickens', 'dogs', 'cats']::text[]),
  uses text[] NOT NULL DEFAULT '{}' CHECK (uses <@ ARRAY['edible', 'melliferous', 'hedge', 'shade', 'decor', 'medicinal', 'soil', 'repellent']::text[]),
  temperature text CHECK (temperature IS NULL OR length(temperature) <= 120),
  space_id uuid REFERENCES homestead_spaces (item_id) ON DELETE SET NULL
);
CREATE INDEX plants_space ON plants (space_id) WHERE space_id IS NOT NULL;

-- Rappels du calendrier potager déjà faits : une tâche par mois et par geste.
CREATE TABLE garden_reminders (
  month text NOT NULL CHECK (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  action text NOT NULL CHECK (action IN ('sow', 'plant', 'harvest')),
  task_item_id uuid REFERENCES items (id) ON DELETE SET NULL,
  plants smallint NOT NULL CHECK (plants >= 1),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (month, action)
);

-- Critères de la recherche de terrain (une ligne) et expéditeurs des alertes.
CREATE TABLE land_criteria (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  max_price_cents bigint CHECK (max_price_cents IS NULL OR max_price_cents > 0),
  min_surface_m2 integer CHECK (min_surface_m2 IS NULL OR min_surface_m2 > 0),
  -- Domaines dont les mails sont des alertes de terrain (immoweb.be, zimmo.be…).
  alert_senders text[] NOT NULL DEFAULT ARRAY['immoweb.be', 'zimmo.be', 'immovlan.be', 'logic-immo.be']::text[]
    CHECK (cardinality(alert_senders) <= 30),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO land_criteria (id) VALUES (true);

-- Annonces de terrain : un élément `land_listing` chacune, notée sur les
-- critères (prix, surface) et sur les notes d'Alex (isolement, accès,
-- risques climatiques), qu'il pose après avoir regardé.
CREATE TABLE land_listings (
  item_id uuid PRIMARY KEY REFERENCES items (id) ON DELETE CASCADE,
  url text CHECK (url IS NULL OR (url ~ '^https?://' AND length(url) <= 1000)),
  site text CHECK (site IS NULL OR length(site) <= 120),
  locality text CHECK (locality IS NULL OR length(locality) <= 160),
  price_cents bigint CHECK (price_cents IS NULL OR price_cents BETWEEN 0 AND 100000000000),
  surface_m2 integer CHECK (surface_m2 IS NULL OR surface_m2 BETWEEN 1 AND 100000000),
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'to_visit', 'favorite', 'rejected')),
  isolation smallint CHECK (isolation IS NULL OR isolation BETWEEN 1 AND 5),
  access smallint CHECK (access IS NULL OR access BETWEEN 1 AND 5),
  climate smallint CHECK (climate IS NULL OR climate BETWEEN 1 AND 5),
  mail_item_id uuid REFERENCES items (id) ON DELETE SET NULL,
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'mail'))
);
CREATE UNIQUE INDEX land_listings_url ON land_listings (url) WHERE url IS NOT NULL;

-- Lecture des alertes par Claude (sans outil), comme les réservations (lot 6).
CREATE TABLE land_extractions (
  mail_item_id uuid PRIMARY KEY REFERENCES items (id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'done', 'empty', 'failed')),
  attempts smallint NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 10),
  listings smallint NOT NULL DEFAULT 0 CHECK (listings >= 0),
  error text CHECK (error IS NULL OR length(error) <= 300),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX land_extractions_pending ON land_extractions (created_at) WHERE status = 'pending';
CREATE TRIGGER land_extractions_updated_at BEFORE UPDATE ON land_extractions
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
