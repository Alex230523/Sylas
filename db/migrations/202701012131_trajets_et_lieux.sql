-- Trajets et lieux (demande d'Alex du 1er janvier 2027, ADR 0085) : ses lieux fréquents, les signaux « parti » et
-- « arrivé » envoyés par l'iPhone, et les trajets qu'ils dessinent. SYLAS en apprend la durée habituelle de
-- chaque trajet. Rien ne sort de SYLAS dans ce lot.

-- Une portée de jeton de plus, « trajets » : elle ne permet que de signaler un départ ou une arrivée.
ALTER TABLE capture_tokens DROP CONSTRAINT capture_tokens_scope_check;
ALTER TABLE capture_tokens ADD CONSTRAINT capture_tokens_scope_check
  CHECK (scope IN ('capture','assistant','documents','sante','sport','notes','streameo','homestead','messages','voyages','consommables','trajets'));

-- Un lieu fréquent : domicile, travail, salle… L'adresse est facultative (elle servira aux itinéraires).
CREATE TABLE frequent_places (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 60),
  kind text NOT NULL DEFAULT 'other' CHECK (kind IN ('home', 'work', 'gym', 'club', 'station', 'shop', 'family', 'other')),
  address text CHECK (address IS NULL OR length(address) BETWEEN 1 AND 200),
  position integer NOT NULL DEFAULT 0,
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Deux lieux actifs ne portent pas le même nom (casse et accents ignorés) : le Raccourci les désigne par leur nom.
CREATE UNIQUE INDEX frequent_places_name_idx ON frequent_places (f_unaccent(lower(trim(name)))) WHERE archived_at IS NULL;

-- Un signal de l'iPhone : « je pars de » ou « j'arrive à » un lieu.
CREATE TABLE place_signals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  place_id uuid NOT NULL REFERENCES frequent_places (id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('arrive', 'leave')),
  at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX place_signals_at_idx ON place_signals (at DESC);

-- Un trajet mesuré : parti d'un lieu, arrivé à un autre. Le moyen de transport est facultatif.
CREATE TABLE commutes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  from_place_id uuid NOT NULL REFERENCES frequent_places (id) ON DELETE CASCADE,
  to_place_id uuid NOT NULL REFERENCES frequent_places (id) ON DELETE CASCADE,
  left_at timestamptz NOT NULL,
  arrived_at timestamptz NOT NULL,
  mode text CHECK (mode IS NULL OR mode IN ('transit', 'train', 'bike', 'walk', 'car')),
  source text NOT NULL DEFAULT 'iphone' CHECK (source IN ('iphone', 'manual')),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (arrived_at > left_at),
  CHECK (from_place_id <> to_place_id),
  -- Un même départ ne fait qu'un trajet.
  UNIQUE (from_place_id, left_at)
);

CREATE INDEX commutes_pair_idx ON commutes (from_place_id, to_place_id, left_at DESC);
