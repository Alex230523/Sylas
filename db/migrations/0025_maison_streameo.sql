-- Lot 09 · Maison connectée et Streameo (docs/cahier-des-charges/maison-streameo.md,
-- src/domains/home, src/domains/streameo, ADR 0035).
--
-- - MAISON : Home Assistant tourne sur le NAS (profil Docker « maison ») ;
--   SYLAS garde une COPIE de l'état de ses appareils (relue toutes les
--   5 minutes et après chaque action), les réglages des règles, et les plans
--   d'absence validés par Alex pour un voyage ;
-- - STREAMEO : la plateforme vidéo d'Alex pousse ses événements de lecture
--   (jeton de portée « streameo », contrat Streameo v1) ; SYLAS en tire les
--   profils, la reprise de lecture et l'historique (films vus comptés pour le
--   Hall of Fame). Aucune image, aucune vidéo n'est gardée ici.

-- ── Maison ──────────────────────────────────────────────────────────────

CREATE TABLE home_entities (
  entity_id text PRIMARY KEY CHECK (entity_id ~ '^[a-z0-9_]+\.[a-z0-9_]+$' AND length(entity_id) <= 255),
  domain text NOT NULL CHECK (domain ~ '^[a-z0-9_]+$'),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 200),
  area text CHECK (area IS NULL OR length(area) <= 100),
  state text NOT NULL CHECK (length(state) <= 255),
  -- Seulement les attributs utiles à l'écran (luminosité, températures, position…), jamais une image.
  attributes jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(attributes) = 'object' AND octet_length(attributes::text) <= 4096),
  last_changed timestamptz,
  -- Épinglé par Alex en tête de la page Maison.
  favorite boolean NOT NULL DEFAULT false,
  seen_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX home_entities_area ON home_entities (area, domain);

-- Une seule ligne : les scènes des règles et le texte de la réponse automatique.
CREATE TABLE home_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  movie_scene text CHECK (movie_scene IS NULL OR movie_scene ~ '^scene\.[a-z0-9_]+$'),
  movie_end_scene text CHECK (movie_end_scene IS NULL OR movie_end_scene ~ '^scene\.[a-z0-9_]+$'),
  away_scene text CHECK (away_scene IS NULL OR away_scene ~ '^scene\.[a-z0-9_]+$'),
  back_scene text CHECK (back_scene IS NULL OR back_scene ~ '^scene\.[a-z0-9_]+$'),
  -- Boîtes mail (connecteurs) qui reçoivent la réponse automatique d'un voyage.
  away_mailboxes text[] NOT NULL DEFAULT '{}' CHECK (cardinality(away_mailboxes) <= 10),
  away_message text CHECK (away_message IS NULL OR length(away_message) BETWEEN 1 AND 2000),
  -- Dernière scène « soirée » posée par la règle (pas deux fois dans la même soirée).
  movie_scene_at timestamptz,
  movie_end_scene_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO home_settings (id) VALUES (true);

-- Mode absence d'un voyage, VALIDÉ par Alex (proposition « set_away_mode ») :
-- la règle pose la scène d'absence au départ et celle du retour le dernier jour.
CREATE TABLE home_away_plans (
  trip_id uuid PRIMARY KEY REFERENCES items (id) ON DELETE CASCADE,
  starts_on date NOT NULL,
  ends_on date NOT NULL CHECK (ends_on >= starts_on),
  away_scene text CHECK (away_scene IS NULL OR away_scene ~ '^scene\.[a-z0-9_]+$'),
  back_scene text CHECK (back_scene IS NULL OR back_scene ~ '^scene\.[a-z0-9_]+$'),
  away_applied_at timestamptz,
  back_applied_at timestamptz,
  -- Boîtes mail (connecteurs) et texte de la réponse automatique, programmée sur les dates du voyage.
  mailboxes text[] NOT NULL DEFAULT '{}' CHECK (cardinality(mailboxes) <= 10),
  message text CHECK (message IS NULL OR length(message) BETWEEN 1 AND 2000),
  -- Boîtes où elle a bien été posée (la règle réessaie les autres au passage suivant).
  replies_set text[] NOT NULL DEFAULT '{}',
  accepted_at timestamptz NOT NULL DEFAULT now(),
  cancelled_at timestamptz
);

-- ── Streameo ────────────────────────────────────────────────────────────

CREATE TABLE media_profiles (
  id text PRIMARY KEY CHECK (length(id) BETWEEN 1 AND 100),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
  seen_at timestamptz NOT NULL DEFAULT now()
);

-- Une ligne par profil × vidéo : où en est la lecture, et si elle a été finie.
CREATE TABLE media_watch (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id text NOT NULL REFERENCES media_profiles (id) ON DELETE CASCADE,
  media_id text NOT NULL CHECK (length(media_id) BETWEEN 1 AND 200),
  kind text NOT NULL CHECK (kind IN ('movie', 'episode', 'video')),
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 300),
  series_title text CHECK (series_title IS NULL OR length(series_title) <= 300),
  season smallint CHECK (season IS NULL OR season BETWEEN 0 AND 1000),
  episode smallint CHECK (episode IS NULL OR episode BETWEEN 0 AND 10000),
  year smallint CHECK (year IS NULL OR year BETWEEN 1880 AND 2100),
  duration_seconds integer CHECK (duration_seconds IS NULL OR duration_seconds BETWEEN 1 AND 172800),
  position_seconds integer NOT NULL DEFAULT 0 CHECK (position_seconds BETWEEN 0 AND 172800),
  -- Lien vers la vidéo dans Streameo (adresse vérifiée à la réception).
  url text CHECK (url IS NULL OR (url ~ '^https?://' AND length(url) <= 1000)),
  status text NOT NULL DEFAULT 'watching' CHECK (status IN ('watching', 'finished')),
  first_started_at timestamptz NOT NULL,
  last_event_at timestamptz NOT NULL,
  finished_at timestamptz,
  finish_count integer NOT NULL DEFAULT 0 CHECK (finish_count >= 0),
  UNIQUE (profile_id, media_id)
);
CREATE INDEX media_watch_recent ON media_watch (last_event_at DESC);

-- Chaque visionnage fini (un film revu compte deux fois) : historique et récap de l'année.
CREATE TABLE media_finishes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  watch_id uuid NOT NULL REFERENCES media_watch (id) ON DELETE CASCADE,
  finished_at timestamptz NOT NULL
);
CREATE INDEX media_finishes_at ON media_finishes (finished_at DESC);

-- Identifiants des événements déjà reçus : Streameo peut renvoyer un lot sans doublon.
CREATE TABLE media_events_seen (
  event_id text PRIMARY KEY CHECK (length(event_id) BETWEEN 1 AND 100),
  received_at timestamptz NOT NULL DEFAULT now()
);

-- Adresse de Streameo (liens « Reprendre » vérifiés contre elle).
CREATE TABLE media_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  base_url text CHECK (base_url IS NULL OR (base_url ~ '^https?://' AND length(base_url) <= 300)),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO media_settings (id) VALUES (true);

-- ── Jetons et objectifs ─────────────────────────────────────────────────

ALTER TABLE capture_tokens DROP CONSTRAINT capture_tokens_scope_check;
ALTER TABLE capture_tokens ADD CONSTRAINT capture_tokens_scope_check
  CHECK (scope IN ('capture', 'assistant', 'documents', 'sante', 'sport', 'notes', 'streameo'));

ALTER TABLE life_goals DROP CONSTRAINT life_goals_metric_check;
ALTER TABLE life_goals ADD CONSTRAINT life_goals_metric_check CHECK (metric IN (
  'countries', 'new_countries', 'trips', 'tickets', 'sport_sessions', 'sport_km', 'trophies', 'bucket', 'books', 'films', 'manual'));
