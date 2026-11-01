-- Lot 01 · Module Agenda (docs/cahier-des-charges/agenda.md, src/domains/calendar,
-- ADR 0014 « Agenda synchronisé dans les deux sens »).
--
-- SYLAS garde une copie des calendriers d'Apple Calendar (iCloud CalDAV) et du
-- flux de Powerchair Manager. Un événement est un « élément » (items, kind
-- event) : titre et description dans items, le reste ici. Les changements
-- faits dans SYLAS partent vers iCloud par une boîte d'envoi (calendar_outbox),
-- avec contrôle de version (ETag) : une modification faite entre-temps sur
-- l'iPhone n'est jamais écrasée en silence.

CREATE TABLE calendars (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  connector_id text NOT NULL REFERENCES connectors (id) ON DELETE CASCADE,
  -- Adresse de la collection CalDAV (ou « flux » pour un abonnement .ics, dont l'URL secrète reste chiffrée).
  remote_url text NOT NULL,
  display_name text NOT NULL CHECK (length(trim(display_name)) BETWEEN 1 AND 120),
  remote_color text CHECK (remote_color IS NULL OR remote_color ~ '^#[0-9A-Fa-f]{6}$'),
  -- Contexte des événements de ce calendrier (couleur dans l'agenda, filtres, modèles de tâches).
  context_id text REFERENCES contexts (id) ON UPDATE CASCADE,
  sync_enabled boolean NOT NULL DEFAULT true,
  -- false pour un abonnement (flux Powerchair Manager) ou un calendrier partagé en lecture seule.
  writable boolean NOT NULL DEFAULT true,
  -- Calendrier où SYLAS crée les événements quand rien d'autre n'est précisé.
  is_default boolean NOT NULL DEFAULT false,
  -- Jeton de version de la collection (CalendarServer getctag) : inchangé = rien à relire.
  ctag text,
  last_synced_at timestamptz,
  -- Calendrier disparu chez la source : ses événements sont archivés, la ligne reste pour l'historique.
  removed_at timestamptz,
  position integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (connector_id, remote_url),
  CHECK (NOT is_default OR writable)
);
CREATE UNIQUE INDEX calendars_single_default ON calendars ((true)) WHERE is_default AND removed_at IS NULL;
CREATE TRIGGER calendars_updated_at BEFORE UPDATE ON calendars
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE calendar_events (
  item_id uuid PRIMARY KEY REFERENCES items (id) ON DELETE CASCADE,
  calendar_id uuid NOT NULL REFERENCES calendars (id) ON DELETE CASCADE,
  -- Adresse de l'objet chez la source (une ressource .ics = un UID, avec ses exceptions).
  href text NOT NULL,
  uid text NOT NULL,
  etag text,
  -- Objet iCalendar complet tel que reçu (ou à envoyer) : SYLAS ne modifie que les
  -- champs qu'il gère et rend le reste intact (alarmes, invités, pièces jointes…).
  ics text NOT NULL,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  all_day boolean NOT NULL DEFAULT false,
  location text CHECK (location IS NULL OR length(location) <= 500),
  recurring boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed', 'tentative', 'cancelled')),
  -- synced = identique à la source ; pending_* = changement fait dans SYLAS, pas encore envoyé.
  sync_state text NOT NULL DEFAULT 'synced' CHECK (sync_state IN ('synced', 'pending_create', 'pending_update', 'pending_delete')),
  -- Jusqu'où les occurrences d'un événement récurrent sont calculées (fenêtre glissante).
  occurrences_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (calendar_id, href),
  CHECK (ends_at >= starts_at)
);
CREATE INDEX calendar_events_calendar ON calendar_events (calendar_id);
CREATE INDEX calendar_events_pending ON calendar_events (sync_state) WHERE sync_state <> 'synced';
CREATE TRIGGER calendar_events_updated_at BEFORE UPDATE ON calendar_events
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Occurrences calculées (une ligne pour un événement simple, une par date pour
-- un événement récurrent, dans la fenêtre « 90 jours en arrière → 400 jours en avant »).
CREATE TABLE calendar_occurrences (
  event_item_id uuid NOT NULL REFERENCES calendar_events (item_id) ON DELETE CASCADE,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  all_day boolean NOT NULL,
  -- Titre propre à une occurrence modifiée dans Apple Calendar (exception), sinon celui de l'événement.
  title text,
  PRIMARY KEY (event_item_id, starts_at),
  CHECK (ends_at >= starts_at)
);
CREATE INDEX calendar_occurrences_start ON calendar_occurrences (starts_at);

-- Boîte d'envoi vers la source. Une seule opération en attente par événement :
-- plusieurs modifications avant l'envoi se fusionnent (src/domains/calendar/events.ts).
CREATE TABLE calendar_outbox (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_item_id uuid NOT NULL REFERENCES items (id) ON DELETE CASCADE,
  connector_id text NOT NULL REFERENCES connectors (id) ON DELETE CASCADE,
  operation text NOT NULL CHECK (operation IN ('create', 'update', 'delete')),
  calendar_url text NOT NULL,
  href text NOT NULL,
  -- Objet à écrire (absent pour une suppression).
  ics text,
  -- Version de la source sur laquelle la modification a été faite (If-Match).
  base_etag text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'done', 'conflict', 'failed')),
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  CHECK ((operation = 'delete') = (ics IS NULL))
);
CREATE UNIQUE INDEX calendar_outbox_one_pending ON calendar_outbox (event_item_id) WHERE status = 'pending';
CREATE INDEX calendar_outbox_due ON calendar_outbox (connector_id, next_attempt_at) WHERE status = 'pending';
CREATE TRIGGER calendar_outbox_updated_at BEFORE UPDATE ON calendar_outbox
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
