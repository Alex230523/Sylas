-- 0056_commandes_amazon.sql
-- Pourquoi cette migration : lot 20, paquet « Exports ». Alex dépose
-- l'historique de commandes de son export RGPD Amazon ; chaque article
-- attend son tri : « Ajouter à l'inventaire » (un objet avec date d'achat,
-- prix et fin de garantie) ou « Ignorer » (consommables, cadeaux…). Une
-- ligne par article et par commande, pour qu'un export plus récent ne
-- repropose pas ce qui a déjà été trié. Les montants ne sont PAS des
-- dépenses : elles arrivent déjà par la banque (Actual Budget).
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué.

CREATE TABLE amazon_order_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id text NOT NULL CHECK (length(order_id) BETWEEN 1 AND 60),
  -- ASIN, ou empreinte du nom quand l'export n'en donne pas.
  product_key text NOT NULL CHECK (length(product_key) BETWEEN 1 AND 60),
  ordered_on date NOT NULL,
  product_name text NOT NULL CHECK (length(product_name) BETWEEN 1 AND 500),
  quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 100000),
  unit_price_cents bigint CHECK (unit_price_cents >= 0),
  currency text CHECK (currency ~ '^[A-Z]{3}$'),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'added', 'ignored')),
  object_id uuid REFERENCES items (id) ON DELETE SET NULL,
  imported_at timestamptz NOT NULL DEFAULT now(),
  sorted_at timestamptz,
  UNIQUE (order_id, product_key)
);

CREATE INDEX amazon_order_lines_pending ON amazon_order_lines (ordered_on DESC) WHERE status = 'pending';
