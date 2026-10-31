-- Lot 00 · Centre des connecteurs (ADR 0006).
--
-- Un connecteur relie SYLAS à une source externe (iCloud, Outlook, Gmail,
-- Enable Banking, Strava…). C'est toujours le NAS qui va chercher les données :
-- aucune source n'écrit directement dans SYLAS. Les identifiants d'accès sont
-- chiffrés par l'application (colonne secrets_encrypted, ADR 0007).

CREATE TABLE connectors (
  id text PRIMARY KEY CHECK (id ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  -- Type de connecteur, défini dans src/connectors/registry.ts (icloud-caldav, outlook-graph…).
  kind text NOT NULL CHECK (kind ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  label text NOT NULL CHECK (length(trim(label)) BETWEEN 1 AND 80),
  -- Contexte par défaut des éléments importés (ex. le Gmail de Tigerstorm → tigerstorm).
  context_id text REFERENCES contexts (id) ON UPDATE CASCADE,
  enabled boolean NOT NULL DEFAULT false,
  -- Réglages non secrets (adresse du serveur, calendriers choisis…).
  config jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(config) = 'object'),
  -- Jetons et mots de passe d'application, chiffrés (format v1.<clé>.<iv>.<tag>.<données>).
  secrets_encrypted text,
  sync_interval_minutes integer NOT NULL DEFAULT 15 CHECK (sync_interval_minutes BETWEEN 1 AND 10080),
  -- Position de la dernière synchronisation (jeton de synchro CalDAV, deltaLink Graph, historyId Gmail…).
  cursor text,
  status text NOT NULL DEFAULT 'never' CHECK (status IN ('never', 'ok', 'error', 'needs_auth')),
  last_sync_at timestamptz,
  last_success_at timestamptz,
  last_error text,
  consecutive_failures integer NOT NULL DEFAULT 0,
  -- Fin du consentement (banques : environ 180 jours) ou du jeton d'accès.
  consent_expires_at timestamptz,
  -- Demande « Synchroniser maintenant » en attente, prise en charge par le worker.
  sync_requested_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER connectors_updated_at BEFORE UPDATE ON connectors
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE connector_runs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  connector_id text NOT NULL REFERENCES connectors (id) ON DELETE CASCADE,
  trigger text NOT NULL CHECK (trigger IN ('schedule', 'manual')),
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  status text NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'ok', 'error')),
  items_created integer NOT NULL DEFAULT 0,
  items_updated integer NOT NULL DEFAULT 0,
  error text
);
CREATE INDEX connector_runs_recent ON connector_runs (connector_id, started_at DESC);
