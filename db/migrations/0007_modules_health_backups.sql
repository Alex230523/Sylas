-- Lot 00 · Interrupteurs de modules, santé du système, battements du worker
-- et historique des sauvegardes.

-- État choisi pour chaque module livré (le catalogue vit dans src/lib/modules/registry.ts).
-- Pas de ligne = état par défaut du module.
CREATE TABLE module_settings (
  module_id text PRIMARY KEY CHECK (module_id ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  enabled boolean NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER module_settings_updated_at BEFORE UPDATE ON module_settings
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Dernier résultat de chaque sonde de santé (base, disque, sauvegarde, connecteurs…).
CREATE TABLE system_checks (
  name text PRIMARY KEY CHECK (name ~ '^[a-z][a-z_]*$'),
  status text NOT NULL CHECK (status IN ('ok', 'warning', 'critical', 'unknown')),
  message text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(details) = 'object'),
  checked_at timestamptz NOT NULL DEFAULT now(),
  -- Date du dernier changement d'état : sert à n'alerter qu'aux transitions.
  changed_at timestamptz NOT NULL DEFAULT now()
);

-- Le worker écrit ici toutes les 30 secondes ; un silence trop long signale qu'il est arrêté.
CREATE TABLE worker_heartbeats (
  worker text PRIMARY KEY,
  started_at timestamptz NOT NULL,
  beat_at timestamptz NOT NULL DEFAULT now(),
  version text
);

-- Écrit par les scripts de deploy/backup : sauvegardes nocturnes et tests de restauration.
CREATE TABLE backup_runs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('nightly', 'manual', 'restore_test')),
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  status text NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'ok', 'error')),
  snapshot_id text,
  size_bytes bigint,
  message text
);
CREATE INDEX backup_runs_recent ON backup_runs (kind, started_at DESC);
