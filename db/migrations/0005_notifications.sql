-- Lot 00 · Notifications dans SYLAS et notifications push vers l'iPhone (PWA).

CREATE TABLE notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  level text NOT NULL CHECK (level IN ('info', 'success', 'warning', 'critical')),
  title text NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 200),
  body text CHECK (body IS NULL OR length(body) <= 2000),
  -- Lien interne uniquement (commence par /) : une notification n'envoie jamais vers un autre site.
  href text CHECK (href IS NULL OR (href ~ '^/' AND href !~ '^//')),
  item_id uuid REFERENCES items (id) ON DELETE SET NULL,
  -- Qui a produit la notification : system, worker, connector:…, automation:…
  source text NOT NULL,
  -- Même clé = même alerte : tant qu'elle n'est pas lue, elle n'est pas dupliquée.
  dedupe_key text,
  read_at timestamptz,
  pushed_at timestamptz
);
CREATE UNIQUE INDEX notifications_dedupe_unread ON notifications (dedupe_key)
  WHERE dedupe_key IS NOT NULL AND read_at IS NULL;
CREATE INDEX notifications_unread ON notifications (created_at DESC) WHERE read_at IS NULL;
CREATE INDEX notifications_recent ON notifications (created_at DESC);

-- Un abonnement par appareil (iPhone installé en PWA, ordinateur…).
CREATE TABLE push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  endpoint text NOT NULL UNIQUE CHECK (endpoint ~ '^https://'),
  p256dh text NOT NULL,
  auth_secret text NOT NULL,
  device_label text CHECK (device_label IS NULL OR length(device_label) <= 80),
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_success_at timestamptz,
  failure_count integer NOT NULL DEFAULT 0
);
