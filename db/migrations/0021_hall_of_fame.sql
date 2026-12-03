-- Lot 06 · Hall of Fame et objectifs (docs/cahier-des-charges/hall-of-fame.md, src/domains/halloffame, ADR 0031).
--
-- La mémoire des réussites : billets (ciné, concerts, vols, hôtels…),
-- trophées gagnés seuls (record, nouveau pays, médaille, compétence, ligne de
-- la bucket list), objectifs de l'année à progression automatique, récap de
-- l'année et idée du mois. La bucket list est la liste « Lore » importée de
-- Notion au lot 1 : des éléments `goal` (metadata.list = "lore"), cochés dans
-- metadata.done.

-- Billets : un élément `ticket` par billet ou réservation. Rattaché si besoin
-- à un voyage, à un lieu, à l'événement de l'agenda et au mail d'origine.
-- La référence de réservation n'est PAS gardée : elle reste dans le mail.
CREATE TABLE tickets (
  item_id uuid PRIMARY KEY REFERENCES items (id) ON DELETE CASCADE,
  category text NOT NULL CHECK (category IN (
    'cinema', 'concert', 'theatre', 'show', 'sport', 'festival', 'museum',
    'flight', 'train', 'bus', 'boat', 'hotel', 'rental', 'restaurant', 'other')),
  venue text CHECK (venue IS NULL OR length(venue) <= 200),
  city text CHECK (city IS NULL OR length(city) <= 160),
  country_code text CHECK (country_code IS NULL OR country_code ~ '^[A-Z]{2}$'),
  place_id uuid REFERENCES places (item_id) ON DELETE SET NULL,
  -- Jour (toujours) et heure (si connue), à l'heure locale de l'événement.
  starts_on date NOT NULL,
  starts_at timestamptz,
  ends_on date,
  ends_at timestamptz,
  price_cents bigint CHECK (price_cents IS NULL OR price_cents BETWEEN 0 AND 100000000),
  currency text CHECK (currency IS NULL OR currency ~ '^[A-Z]{3}$'),
  trip_id uuid REFERENCES trips (item_id) ON DELETE SET NULL,
  event_item_id uuid REFERENCES items (id) ON DELETE SET NULL,
  mail_item_id uuid REFERENCES items (id) ON DELETE SET NULL,
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'mail')),
  notes text CHECK (notes IS NULL OR length(notes) <= 2000),
  CHECK (ends_on IS NULL OR starts_on <= ends_on),
  CHECK ((price_cents IS NULL) = (currency IS NULL))
);
CREATE INDEX tickets_day ON tickets (starts_on DESC);
CREATE INDEX tickets_trip ON tickets (trip_id) WHERE trip_id IS NOT NULL;
-- Un mail de réservation ne donne qu'un billet.
CREATE UNIQUE INDEX tickets_mail ON tickets (mail_item_id) WHERE mail_item_id IS NOT NULL;

-- Lecture des mails « billet » par Claude (règle « Réservation → tout se
-- range ») : ce qu'il en a tiré, VALIDÉ par un schéma, et la proposition faite
-- à Alex. Le mail est un contenu extérieur : rien n'est créé sans son clic.
CREATE TABLE booking_extractions (
  mail_item_id uuid PRIMARY KEY REFERENCES items (id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'proposed', 'not_booking', 'failed')),
  attempts smallint NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 10),
  extracted jsonb CHECK (extracted IS NULL OR jsonb_typeof(extracted) = 'object'),
  proposal_id uuid REFERENCES ai_proposals (id) ON DELETE SET NULL,
  model text CHECK (model IS NULL OR length(model) <= 80),
  error text CHECK (error IS NULL OR length(error) <= 300),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX booking_extractions_pending ON booking_extractions (created_at) WHERE status = 'pending';
CREATE TRIGGER booking_extractions_updated_at BEFORE UPDATE ON booking_extractions
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Trophées : un élément `trophy` chacun. Un trophée automatique a un code
-- unique (« pays-JP », « medaille-seances-100 »…) : il n'est gagné qu'une fois.
CREATE TABLE trophies (
  item_id uuid PRIMARY KEY REFERENCES items (id) ON DELETE CASCADE,
  code text UNIQUE CHECK (code IS NULL OR code ~ '^[a-z0-9-]{1,120}$'),
  category text NOT NULL CHECK (category IN ('sport', 'voyage', 'culture', 'bucket', 'objectif', 'vie')),
  earned_on date NOT NULL,
  description text CHECK (description IS NULL OR length(description) <= 500),
  -- Ce qui l'a fait gagner (séance, lieu, objectif…).
  source_item_id uuid REFERENCES items (id) ON DELETE SET NULL
);
CREATE INDEX trophies_earned ON trophies (earned_on DESC);

-- Objectifs de l'année : un élément `goal` (metadata.module = "hall-of-fame")
-- avec une mesure calculée depuis les autres modules, ou tenue à la main.
CREATE TABLE life_goals (
  item_id uuid PRIMARY KEY REFERENCES items (id) ON DELETE CASCADE,
  year smallint NOT NULL CHECK (year BETWEEN 2000 AND 2100),
  metric text NOT NULL CHECK (metric IN (
    'countries', 'new_countries', 'trips', 'tickets', 'sport_sessions', 'sport_km', 'trophies', 'bucket', 'manual')),
  -- Billets : une catégorie (« concert ») ou toutes.
  ticket_category text CHECK (ticket_category IS NULL OR ticket_category ~ '^[a-z]+$'),
  target numeric(10, 1) NOT NULL CHECK (target > 0 AND target <= 1000000),
  manual_value numeric(10, 1) NOT NULL DEFAULT 0 CHECK (manual_value >= 0),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'achieved', 'abandoned')),
  achieved_on date,
  CHECK ((status = 'achieved') = (achieved_on IS NOT NULL)),
  CHECK (metric = 'tickets' OR ticket_category IS NULL)
);
CREATE INDEX life_goals_year ON life_goals (year);

-- Récap de l'année : les chiffres (calculés le 31 décembre, recalculables) et
-- le texte à graver sur le cadre hexagonal (brouillon de Claude, puis d'Alex).
CREATE TABLE year_recaps (
  year smallint PRIMARY KEY CHECK (year BETWEEN 2000 AND 2100),
  stats jsonb NOT NULL CHECK (jsonb_typeof(stats) = 'object'),
  frame_text text CHECK (frame_text IS NULL OR length(frame_text) <= 400),
  frame_source text CHECK (frame_source IS NULL OR frame_source IN ('claude', 'sylas', 'alex')),
  computed_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((frame_text IS NULL) = (frame_source IS NULL))
);
CREATE TRIGGER year_recaps_updated_at BEFORE UPDATE ON year_recaps
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Idée du mois : une ligne de la bucket list proposée le 1er du mois.
CREATE TABLE monthly_ideas (
  month text PRIMARY KEY CHECK (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  goal_item_id uuid NOT NULL REFERENCES items (id) ON DELETE CASCADE,
  reason text CHECK (reason IS NULL OR length(reason) <= 300),
  source text NOT NULL CHECK (source IN ('claude', 'sylas')),
  created_at timestamptz NOT NULL DEFAULT now()
);
