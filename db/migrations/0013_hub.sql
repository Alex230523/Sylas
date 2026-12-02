-- Lot 02 · Méga hub business (docs/cahier-des-charges/mega-hub.md, src/domains/hub,
-- packages/contrat-sylas, ADR 0021).
--
-- Chaque app (Powerchair Manager, Prêt, Volte…) est un connecteur de type
-- « app-sylas » : SYLAS va chercher ses tâches, ses demandes et ses indicateurs
-- par le contrat SYLAS ; l'app ne pousse rien. Tâches et demandes sont des
-- éléments (app_task, app_request) ; ces tables gardent ce qui leur est propre.
CREATE TABLE hub_tasks (
  item_id uuid PRIMARY KEY REFERENCES items (id) ON DELETE CASCADE,
  connector_id text NOT NULL REFERENCES connectors (id) ON DELETE CASCADE,
  remote_id text NOT NULL CHECK (length(remote_id) BETWEEN 1 AND 200),
  status text NOT NULL CHECK (status IN ('open', 'in_progress', 'waiting', 'done', 'cancelled')),
  priority text NOT NULL CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  due_on date,
  -- « Ouvrir dans l'app ».
  url text CHECK (url IS NULL OR url ~ '^https?://'),
  assignee text CHECK (assignee IS NULL OR length(assignee) <= 200),
  -- Regroupement côté app (club, équipe, client…).
  group_label text CHECK (group_label IS NULL OR length(group_label) <= 200),
  remote_updated_at timestamptz NOT NULL,
  -- Fermeture validée par Alex dans SYLAS, en attente d'envoi à l'app.
  close_requested_at timestamptz,
  UNIQUE (connector_id, remote_id)
);
CREATE INDEX hub_tasks_open ON hub_tasks (due_on NULLS LAST) WHERE status NOT IN ('done', 'cancelled');

-- Demandes des utilisateurs : venues d'une app (contrat SYLAS) ou repérées dans
-- un mail par le tri IA (« Demandes utilisateurs → tickets »).
CREATE TABLE hub_requests (
  item_id uuid PRIMARY KEY REFERENCES items (id) ON DELETE CASCADE,
  origin text NOT NULL CHECK (origin IN ('app', 'mail')),
  connector_id text REFERENCES connectors (id) ON DELETE CASCADE,
  remote_id text CHECK (remote_id IS NULL OR length(remote_id) BETWEEN 1 AND 200),
  -- App concernée (identifiant court : powerchair-manager, pret, volte…).
  app text NOT NULL CHECK (app ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  status text NOT NULL CHECK (status IN ('new', 'open', 'waiting', 'closed')),
  priority text NOT NULL CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  requester_name text CHECK (requester_name IS NULL OR length(requester_name) <= 200),
  requester_email text CHECK (requester_email IS NULL OR length(requester_email) <= 320),
  received_at timestamptz NOT NULL,
  url text CHECK (url IS NULL OR url ~ '^https?://'),
  remote_updated_at timestamptz,
  UNIQUE (connector_id, remote_id),
  CHECK ((origin = 'app') = (connector_id IS NOT NULL AND remote_id IS NOT NULL))
);
CREATE INDEX hub_requests_open ON hub_requests (received_at DESC) WHERE status <> 'closed';

-- Indicateurs publiés par chaque app (clubs actifs, utilisateurs, revenus…).
CREATE TABLE hub_metrics (
  connector_id text NOT NULL REFERENCES connectors (id) ON DELETE CASCADE,
  key text NOT NULL CHECK (key ~ '^[a-z0-9_.-]{1,60}$'),
  label text NOT NULL CHECK (length(trim(label)) BETWEEN 1 AND 120),
  value numeric NOT NULL,
  unit text CHECK (unit IS NULL OR length(unit) <= 20),
  period text CHECK (period IS NULL OR length(period) <= 40),
  trend text CHECK (trend IN ('up', 'down', 'flat')),
  position integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (connector_id, key)
);

-- Actions envoyées à une app après validation d'Alex (fermer une tâche).
CREATE TABLE hub_outbox (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  connector_id text NOT NULL REFERENCES connectors (id) ON DELETE CASCADE,
  operation text NOT NULL CHECK (operation IN ('close_task')),
  item_id uuid NOT NULL REFERENCES hub_tasks (item_id) ON DELETE CASCADE,
  -- Clé d'idempotence transmise à l'app : un nouvel essai ne ferme jamais deux fois.
  request_id uuid NOT NULL DEFAULT gen_random_uuid(),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'done', 'failed')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  last_error text CHECK (last_error IS NULL OR length(last_error) <= 300),
  created_at timestamptz NOT NULL DEFAULT now(),
  done_at timestamptz
);
CREATE UNIQUE INDEX hub_outbox_one_pending ON hub_outbox (item_id) WHERE status = 'pending';
CREATE INDEX hub_outbox_due ON hub_outbox (connector_id, next_attempt_at) WHERE status = 'pending';

-- Activité GitHub des dépôts d'Alex (commits, pull requests, issues, versions, CI en échec).
CREATE TABLE github_activity (
  connector_id text NOT NULL REFERENCES connectors (id) ON DELETE CASCADE,
  repo text NOT NULL CHECK (repo ~ '^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$'),
  kind text NOT NULL CHECK (kind IN ('commit', 'pull_request', 'issue', 'release', 'workflow_failure')),
  remote_id text NOT NULL,
  title text NOT NULL CHECK (length(title) <= 500),
  url text NOT NULL CHECK (url ~ '^https://'),
  author text,
  state text,
  occurred_at timestamptz NOT NULL,
  PRIMARY KEY (connector_id, repo, kind, remote_id)
);
CREATE INDEX github_activity_recent ON github_activity (occurred_at DESC);
