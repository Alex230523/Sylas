-- Lot 06 · Voyages et souvenirs (docs/cahier-des-charges/voyages.md, src/domains/travel, ADR 0030).
--
-- Un voyage (élément `trip`) a un itinéraire d'étapes, chacune un lieu
-- (élément `place`) ; ses photos restent dans Immich, SYLAS n'en garde que les
-- métadonnées (date, GPS, ville, pays) pour les rattacher au voyage, poser les
-- pins de la grande carte et écrire le carnet. Les dépenses sont celles des
-- Finances reliées au voyage ; la checklist, des tâches reliées au voyage.

-- Lieux : une ville, une salle, un hôtel… Les coordonnées viennent d'Immich
-- (GPS des photos, ville par ville), d'Alex (sur la carte), ou d'une
-- réservation. Le pays est un code ISO 3166-1 alpha-2 ; son nom s'affiche en
-- français par Intl.DisplayNames.
CREATE TABLE places (
  item_id uuid PRIMARY KEY REFERENCES items (id) ON DELETE CASCADE,
  kind text NOT NULL DEFAULT 'city' CHECK (kind IN ('city', 'venue', 'lodging', 'transport', 'nature', 'other')),
  city text CHECK (city IS NULL OR length(city) <= 160),
  region text CHECK (region IS NULL OR length(region) <= 160),
  country_code text CHECK (country_code IS NULL OR country_code ~ '^[A-Z]{2}$'),
  latitude double precision CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
  longitude double precision CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180),
  -- Premier et dernier jour où Alex y était (étapes, photos, billets).
  first_visited_on date,
  last_visited_on date,
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'immich', 'booking')),
  -- Lieu tiré des photos : « pays|région|ville » d'Immich (une ville = un lieu, rejouable).
  external_key text UNIQUE CHECK (external_key IS NULL OR length(external_key) <= 400),
  CHECK ((latitude IS NULL) = (longitude IS NULL)),
  CHECK (first_visited_on IS NULL OR last_visited_on IS NULL OR first_visited_on <= last_visited_on),
  CHECK ((source = 'immich') = (external_key IS NOT NULL))
);
CREATE INDEX places_country ON places (country_code, first_visited_on) WHERE country_code IS NOT NULL;

-- Voyages : une idée (sans dates), à venir, en cours ou passé (calculé depuis les dates).
CREATE TABLE trips (
  item_id uuid PRIMARY KEY REFERENCES items (id) ON DELETE CASCADE,
  destination text CHECK (destination IS NULL OR length(destination) <= 200),
  starts_on date,
  ends_on date,
  -- Budget prévu, en centimes (comme les Finances).
  budget_cents bigint CHECK (budget_cents IS NULL OR budget_cents BETWEEN 0 AND 100000000),
  currency text NOT NULL DEFAULT 'EUR' CHECK (currency ~ '^[A-Z]{3}$'),
  -- Carnet de voyage : brouillon de Claude, puis texte d'Alex.
  journal text CHECK (journal IS NULL OR length(journal) <= 20000),
  journal_source text CHECK (journal_source IS NULL OR journal_source IN ('claude', 'alex')),
  journal_at timestamptz,
  -- Photo de couverture (identifiant d'Immich) et dernière lecture des photos.
  cover_asset_id text CHECK (cover_asset_id IS NULL OR cover_asset_id ~ '^[0-9a-f-]{36}$'),
  photos_synced_at timestamptz,
  CHECK ((starts_on IS NULL) = (ends_on IS NULL)),
  CHECK (starts_on IS NULL OR starts_on <= ends_on),
  CHECK ((journal IS NULL) = (journal_source IS NULL))
);
CREATE INDEX trips_dates ON trips (starts_on, ends_on);

-- Itinéraire : les étapes d'un voyage, dans l'ordre.
CREATE TABLE trip_stops (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id uuid NOT NULL REFERENCES trips (item_id) ON DELETE CASCADE,
  place_id uuid NOT NULL REFERENCES places (item_id) ON DELETE CASCADE,
  position smallint NOT NULL DEFAULT 0,
  arrive_on date,
  leave_on date,
  notes text CHECK (notes IS NULL OR length(notes) <= 2000),
  CHECK (arrive_on IS NULL OR leave_on IS NULL OR arrive_on <= leave_on)
);
CREATE INDEX trip_stops_trip ON trip_stops (trip_id, position);
CREATE INDEX trip_stops_place ON trip_stops (place_id);

-- Photos d'un voyage, lues dans Immich : métadonnées seulement. L'image reste
-- dans Immich ; SYLAS la montre par une route qui ajoute sa clé d'API.
CREATE TABLE trip_photos (
  trip_id uuid NOT NULL REFERENCES trips (item_id) ON DELETE CASCADE,
  asset_id text NOT NULL CHECK (asset_id ~ '^[0-9a-f-]{36}$'),
  taken_at timestamptz NOT NULL,
  -- Jour de la prise de vue à l'heure locale de la photo (Immich : localDateTime).
  local_day date NOT NULL,
  latitude double precision CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
  longitude double precision CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180),
  -- Tels qu'Immich les donne (géocodage inverse, noms anglais) ; le pays aussi en code ISO.
  city text CHECK (city IS NULL OR length(city) <= 160),
  region text CHECK (region IS NULL OR length(region) <= 160),
  country text CHECK (country IS NULL OR length(country) <= 160),
  country_code text CHECK (country_code IS NULL OR country_code ~ '^[A-Z]{2}$'),
  video boolean NOT NULL DEFAULT false,
  favorite boolean NOT NULL DEFAULT false,
  PRIMARY KEY (trip_id, asset_id),
  CHECK ((latitude IS NULL) = (longitude IS NULL))
);
CREATE INDEX trip_photos_day ON trip_photos (trip_id, taken_at);
