-- Lot 10 · Plan 3D du Homestead (docs/cahier-des-charges/homestead.md, ADR 0037).
--
-- Le plan en trois dimensions du projet d'autonomie :
-- - un TERRAIN (une ligne) : rectangle de rêve ou contours d'un terrain repéré,
--   position (pour le soleil), relief en grille de hauteurs ;
-- - des PARTIES posées dessus : bâtiments et leurs niveaux, pièces, pièces
--   extérieures (cloître, cour, kiosque…), bacs, points d'eau, panneaux… Une
--   partie se PLANIFIE par l'espace du lot 7 qui lui est relié (état, phase,
--   priorité, budget, dépenses, étapes) : rien n'est recopié ;
-- - des LIGNES : rigoles, tuyaux, câbles, conduits, qui dessinent les réseaux
--   (eau, électricité, chaleur, déchets) ;
-- - des FLUX estimés par partie (ce qu'elle consomme, produit ou stocke) ;
-- - des RÈGLES D'ENTRETIEN (au calendrier ou sur un capteur de Home Assistant) ;
-- - des OPTIONS DE CHAUFFAGE à comparer, tant que rien n'est choisi ;
-- - la position des FENÊTRES flottantes de chaque partie, retenue.
-- Coordonnées en mètres dans le repère du terrain : x vers l'est (largeur),
-- y vers le sud (profondeur), z vers le haut ; origine au coin nord-ouest.

CREATE TABLE homestead_plan (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  width_m numeric(6, 1) NOT NULL DEFAULT 64 CHECK (width_m BETWEEN 10 AND 1000),
  depth_m numeric(6, 1) NOT NULL DEFAULT 44 CHECK (depth_m BETWEEN 10 AND 1000),
  -- Contours d'un vrai terrain ([[x, y], …] en mètres) ; sinon le rectangle.
  outline jsonb CHECK (outline IS NULL OR (jsonb_typeof(outline) = 'array' AND jsonb_array_length(outline) BETWEEN 3 AND 200)),
  listing_id uuid REFERENCES land_listings (item_id) ON DELETE SET NULL,
  -- Position du terrain, pour la course du soleil (sinon Bruxelles, dit à l'écran).
  latitude numeric(8, 5) CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
  longitude numeric(8, 5) CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180),
  -- Où est le nord : angle (degrés) entre le haut du plan et le nord réel.
  north_deg smallint NOT NULL DEFAULT 0 CHECK (north_deg BETWEEN 0 AND 359),
  -- Relief : hauteurs en centimètres, une ligne par rangée, tous les `relief_step_m` mètres.
  relief_step_m smallint NOT NULL DEFAULT 2 CHECK (relief_step_m BETWEEN 1 AND 10),
  relief jsonb CHECK (relief IS NULL OR (jsonb_typeof(relief) = 'array' AND octet_length(relief::text) <= 400000)),
  -- Chauffage : besoin annuel saisi (kWh), sinon estimé depuis les surfaces chauffées.
  heat_need_kwh integer CHECK (heat_need_kwh IS NULL OR heat_need_kwh BETWEEN 0 AND 1000000),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO homestead_plan DEFAULT VALUES;

CREATE TABLE homestead_parts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Sorte de partie (catalogue : src/domains/homestead/plan-format.ts).
  kind text NOT NULL CHECK (kind IN (
    'building', 'room', 'outdoor_room', 'kiosk', 'pergola', 'terrace', 'path',
    'garden_bed', 'greenhouse', 'orchard', 'tree', 'hedge', 'coop',
    'pool', 'pond', 'fountain', 'well', 'tank', 'water_treatment',
    'solar', 'battery', 'compost', 'other')),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  -- L'espace du lot 7 qui planifie cette partie (état, phase, budget, étapes).
  space_id uuid UNIQUE REFERENCES homestead_spaces (item_id) ON DELETE SET NULL,
  -- Une pièce appartient à un bâtiment, à l'un de ses niveaux.
  parent_id uuid REFERENCES homestead_parts (id) ON DELETE CASCADE,
  level smallint NOT NULL DEFAULT 0 CHECK (level BETWEEN -3 AND 6),
  x numeric(7, 2) NOT NULL CHECK (x BETWEEN -50 AND 1050),
  y numeric(7, 2) NOT NULL CHECK (y BETWEEN -50 AND 1050),
  w numeric(6, 2) NOT NULL CHECK (w BETWEEN 0.2 AND 300),
  d numeric(6, 2) NOT NULL CHECK (d BETWEEN 0.2 AND 300),
  h numeric(5, 2) NOT NULL CHECK (h BETWEEN 0.05 AND 40),
  rotation smallint NOT NULL DEFAULT 0 CHECK (rotation BETWEEN 0 AND 359),
  roof text NOT NULL DEFAULT 'none' CHECK (roof IN ('none', 'flat', 'green', 'gable', 'hip', 'pyramid', 'shed')),
  material text NOT NULL DEFAULT 'render' CHECK (material IN (
    'stone', 'render', 'wood', 'glass', 'tile', 'soil', 'water', 'metal', 'gravel', 'grass', 'solar')),
  -- Arcades dessinées sur la façade (galerie d'un cloître, bibliothèque…).
  arches smallint NOT NULL DEFAULT 0 CHECK (arches BETWEEN 0 AND 16),
  -- Zone de Home Assistant qui donne le réel (consommation, capteurs, appareils).
  ha_area text CHECK (ha_area IS NULL OR length(ha_area) BETWEEN 1 AND 100),
  notes text CHECK (notes IS NULL OR length(notes) <= 2000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  -- Enlever une partie l'archive : ses étapes et son budget restent, on peut la remettre.
  archived_at timestamptz,
  CHECK (parent_id IS NULL OR kind = 'room'),
  CHECK (kind <> 'room' OR parent_id IS NOT NULL)
);
CREATE INDEX homestead_parts_parent ON homestead_parts (parent_id) WHERE parent_id IS NOT NULL;
CREATE INDEX homestead_parts_live ON homestead_parts (kind) WHERE archived_at IS NULL;

-- Niveaux d'un bâtiment : 0 rez-de-chaussée, 1 étage, -1 sous-sol…
CREATE TABLE homestead_levels (
  part_id uuid NOT NULL REFERENCES homestead_parts (id) ON DELETE CASCADE,
  level smallint NOT NULL CHECK (level BETWEEN -3 AND 6),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
  height_m numeric(4, 2) NOT NULL DEFAULT 2.8 CHECK (height_m BETWEEN 1.8 AND 8),
  PRIMARY KEY (part_id, level)
);

CREATE TABLE homestead_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  network text NOT NULL CHECK (network IN ('water', 'power', 'heat', 'waste')),
  kind text NOT NULL CHECK (kind IN (
    'rain', 'potable', 'grey', 'treated', 'rigole', 'irrigation',
    'production', 'distribution', 'grid',
    'heating', 'hot_water',
    'organic', 'compost')),
  name text CHECK (name IS NULL OR length(name) BETWEEN 1 AND 120),
  -- [[x, y], …] en mètres : 2 à 200 points.
  points jsonb NOT NULL CHECK (jsonb_typeof(points) = 'array' AND jsonb_array_length(points) BETWEEN 2 AND 200),
  from_part uuid REFERENCES homestead_parts (id) ON DELETE SET NULL,
  to_part uuid REFERENCES homestead_parts (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  archived_at timestamptz
);

-- Ce qu'une partie consomme, produit ou stocke, estimé (puis lu dans Home Assistant).
-- Unités par réseau : électricité et chaleur en kWh, eau en litres, déchets en kg.
CREATE TABLE homestead_flows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  part_id uuid NOT NULL REFERENCES homestead_parts (id) ON DELETE CASCADE,
  network text NOT NULL CHECK (network IN ('water', 'power', 'heat', 'waste')),
  direction text NOT NULL CHECK (direction IN ('consume', 'produce', 'store')),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  per_day numeric(10, 3) NOT NULL DEFAULT 0 CHECK (per_day BETWEEN 0 AND 1000000),
  -- Ce qu'il peut contenir (batterie, citerne), pour l'autonomie.
  capacity numeric(12, 2) CHECK (capacity IS NULL OR capacity BETWEEN 0 AND 100000000),
  -- Capteur qui donne le réel (puissance, niveau…), quand la partie existe.
  ha_entity_id text CHECK (ha_entity_id IS NULL OR (ha_entity_id ~ '^[a-z0-9_]+\.[a-z0-9_]+$' AND length(ha_entity_id) <= 255)),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (direction = 'store' OR capacity IS NULL)
);
CREATE INDEX homestead_flows_part ON homestead_flows (part_id);

CREATE TABLE homestead_maintenance (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  part_id uuid NOT NULL REFERENCES homestead_parts (id) ON DELETE CASCADE,
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  trigger text NOT NULL CHECK (trigger IN ('calendar', 'sensor')),
  -- Au calendrier : tous les N jours, seulement certains mois (vide = toute l'année).
  every_days smallint CHECK (every_days IS NULL OR every_days BETWEEN 1 AND 730),
  months smallint[] NOT NULL DEFAULT '{}' CHECK (months <@ ARRAY[1,2,3,4,5,6,7,8,9,10,11,12]::smallint[]),
  -- Sur capteur : la valeur doit rester entre min et max.
  entity_id text CHECK (entity_id IS NULL OR (entity_id ~ '^[a-z0-9_]+\.[a-z0-9_]+$' AND length(entity_id) <= 255)),
  min_value numeric(12, 3),
  max_value numeric(12, 3),
  -- Ce qui se passe : une tâche, une notification, ou un geste de Home Assistant
  -- (vérifié comme un clic d'Alex : jamais serrure, alarme ni porte motorisée).
  action text NOT NULL DEFAULT 'task' CHECK (action IN ('task', 'notify', 'service')),
  service text CHECK (service IS NULL OR service ~ '^[a-z_]+\.[a-z_]+$'),
  target_entity text CHECK (target_entity IS NULL OR (target_entity ~ '^[a-z0-9_]+\.[a-z0-9_]+$' AND length(target_entity) <= 255)),
  active boolean NOT NULL DEFAULT true,
  last_done_on date,
  -- Hors limites au dernier passage : on n'agit qu'au passage de « dans » à « hors ».
  in_alarm boolean NOT NULL DEFAULT false,
  last_fired_at timestamptz,
  task_item_id uuid REFERENCES items (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (trigger <> 'calendar' OR every_days IS NOT NULL),
  CHECK (trigger <> 'sensor' OR (entity_id IS NOT NULL AND (min_value IS NOT NULL OR max_value IS NOT NULL))),
  CHECK (min_value IS NULL OR max_value IS NULL OR min_value <= max_value),
  CHECK (action <> 'service' OR (service IS NOT NULL AND target_entity IS NOT NULL))
);
CREATE INDEX homestead_maintenance_part ON homestead_maintenance (part_id);

-- Options de chauffage à comparer tant qu'aucune n'est choisie.
CREATE TABLE homestead_heat_options (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('heat_pump', 'geothermal', 'wood_stove', 'pellet_stove', 'solar_thermal', 'electric', 'other')),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  install_cents bigint NOT NULL DEFAULT 0 CHECK (install_cents BETWEEN 0 AND 10000000000),
  -- Rendement (bois : 0,8) ou coefficient de performance (pompe à chaleur : 3,5).
  efficiency numeric(4, 2) NOT NULL DEFAULT 1 CHECK (efficiency BETWEEN 0.1 AND 8),
  -- Part du besoin couverte gratuitement (solaire thermique), en %.
  free_share smallint NOT NULL DEFAULT 0 CHECK (free_share BETWEEN 0 AND 100),
  -- Prix d'un kWh de ce qu'elle brûle ou consomme, en centimes.
  energy_price_cents numeric(6, 2) NOT NULL DEFAULT 0 CHECK (energy_price_cents BETWEEN 0 AND 1000),
  chosen boolean NOT NULL DEFAULT false,
  notes text CHECK (notes IS NULL OR length(notes) <= 2000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX homestead_heat_options_chosen ON homestead_heat_options (chosen) WHERE chosen;

-- Où Alex a posé chaque fenêtre flottante d'une partie (pixels dans la vue).
CREATE TABLE homestead_windows (
  part_id uuid NOT NULL REFERENCES homestead_parts (id) ON DELETE CASCADE,
  pane text NOT NULL CHECK (pane IN ('overview', 'energy', 'care', 'actions', 'todo', 'budget', 'plants', 'water')),
  x smallint NOT NULL CHECK (x BETWEEN -2000 AND 6000),
  y smallint NOT NULL CHECK (y BETWEEN -2000 AND 6000),
  hidden boolean NOT NULL DEFAULT false,
  PRIMARY KEY (part_id, pane)
);
