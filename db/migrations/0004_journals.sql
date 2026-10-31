-- Lot 00 · Journal d'événements et journal d'audit (ADR 0005).
--
-- `events` : ce qui s'est passé dans SYLAS (élément créé, lien ajouté,
-- synchronisation ratée…). Les automatisations (lot 2) et les notifications
-- le lisent dans l'ordre, chacune avec son curseur dans `event_cursors`.
--
-- `audit_log` : qui a fait quoi (connexion, réglage modifié, appel à Claude,
-- action envoyée hors de SYLAS). Il est en ajout seul : ni UPDATE, ni DELETE,
-- ni TRUNCATE, même pour l'application.

CREATE TABLE events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  -- Transaction qui a écrit l'événement. Les lecteurs avancent selon (tx_id, id)
  -- et seulement derrière la plus vieille transaction encore ouverte : un
  -- événement écrit par une transaction lente n'est jamais sauté (voir src/lib/events/consume.ts).
  tx_id xid8 NOT NULL DEFAULT pg_current_xact_id(),
  occurred_at timestamptz NOT NULL DEFAULT now(),
  type text NOT NULL CHECK (type ~ '^[a-z_]+(\.[a-z_]+)+$'),
  actor text NOT NULL CHECK (actor ~ '^(owner|system|worker|ai|(connector|automation):[a-z0-9_-]+)$'),
  item_id uuid REFERENCES items (id) ON DELETE SET NULL,
  payload jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(payload) = 'object')
);
CREATE INDEX events_position ON events (tx_id, id);
CREATE INDEX events_type_recent ON events (type, id DESC);
CREATE INDEX events_item ON events (item_id) WHERE item_id IS NOT NULL;

-- Un événement ne se réécrit pas. Seule exception : la suppression d'un élément
-- met item_id à NULL (ON DELETE SET NULL), sans toucher au reste de la ligne.
CREATE FUNCTION events_guard() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
BEGIN
  IF NEW.item_id IS NULL AND OLD.item_id IS NOT NULL
     AND (NEW.id, NEW.tx_id, NEW.occurred_at, NEW.type, NEW.actor, NEW.payload)
         IS NOT DISTINCT FROM (OLD.id, OLD.tx_id, OLD.occurred_at, OLD.type, OLD.actor, OLD.payload) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Un événement ne se modifie pas (id %).', OLD.id
    USING ERRCODE = 'insufficient_privilege';
END
$$;
CREATE TRIGGER events_immutable BEFORE UPDATE ON events
  FOR EACH ROW EXECUTE FUNCTION events_guard();

-- Réveille le worker (LISTEN sylas_events) au COMMIT de chaque écriture d'événements.
CREATE FUNCTION notify_events() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
BEGIN
  PERFORM pg_notify('sylas_events', '');
  RETURN NULL;
END
$$;
CREATE TRIGGER events_notify AFTER INSERT ON events
  FOR EACH STATEMENT EXECUTE FUNCTION notify_events();

-- Position de lecture de chaque consommateur du journal (notifications push, automatisations…).
CREATE TABLE event_cursors (
  consumer text PRIMARY KEY CHECK (consumer ~ '^[a-z0-9._-]+$'),
  last_tx_id xid8 NOT NULL DEFAULT '0',
  last_event_id bigint NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE audit_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(),
  actor text NOT NULL CHECK (actor ~ '^(owner|system|worker|ai|(connector|automation):[a-z0-9_-]+)$'),
  action text NOT NULL CHECK (action ~ '^[a-z_]+(\.[a-z_]+)+$'),
  -- Ce sur quoi porte l'action : identifiant d'élément, de connecteur, de réglage…
  target text,
  details jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(details) = 'object'),
  ip_address text,
  user_agent text
);
CREATE INDEX audit_log_recent ON audit_log (at DESC);
CREATE INDEX audit_log_action ON audit_log (action, at DESC);
CREATE TRIGGER audit_log_append_only BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER audit_log_no_truncate BEFORE TRUNCATE ON audit_log
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_change();
