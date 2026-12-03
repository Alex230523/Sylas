-- Lot 08 · Inventaire digital (docs/cahier-des-charges/inventaire.md, src/domains/inventory, ADR 0034).
--
-- - LIVRES (élément `book`) : ajoutés par scan du code-barres ou ISBN (fiche
--   remplie par Open Library), à la main, ou importés de Notion ; état de
--   lecture, note, dates, couverture gardée ici ;
-- - OBJETS (élément `object`) : pièce, collection, marque, numéro de série,
--   achat, valeur pour l'assurance, fin de garantie, photo ; la facture est
--   un document relié (Documents), l'achat une transaction reliée (Finances) ;
-- - WISHLIST (élément `wish`) : prix, lien, priorité ; « Je l'ai » en fait un
--   objet ;
-- - PRÊTS d'un livre ou d'un objet (à quelqu'un, ou par quelqu'un), reliés à
--   la fiche du CRM, avec la tâche de rappel du retour.
-- Les papiers d'identité restent dans le coffre chiffré des Documents (lot 3).

CREATE TABLE books (
  item_id uuid PRIMARY KEY REFERENCES items (id) ON DELETE CASCADE,
  isbn13 text UNIQUE CHECK (isbn13 IS NULL OR isbn13 ~ '^97[89][0-9]{10}$'),
  authors text[] NOT NULL DEFAULT '{}' CHECK (cardinality(authors) <= 20),
  publisher text CHECK (publisher IS NULL OR length(publisher) <= 200),
  published_year smallint CHECK (published_year IS NULL OR published_year BETWEEN 1000 AND 2100),
  pages integer CHECK (pages IS NULL OR pages BETWEEN 1 AND 100000),
  format text NOT NULL DEFAULT 'paper' CHECK (format IN ('paper', 'ebook', 'audio')),
  status text NOT NULL DEFAULT 'to_read' CHECK (status IN ('wishlist', 'to_read', 'reading', 'read', 'abandoned')),
  rating smallint CHECK (rating IS NULL OR rating BETWEEN 1 AND 5),
  started_on date,
  finished_on date,
  shelf text CHECK (shelf IS NULL OR length(shelf) <= 100),
  -- Couverture (JPEG, PNG ou WebP, 500 Ko au plus), téléchargée une fois depuis Open Library.
  cover bytea CHECK (cover IS NULL OR octet_length(cover) <= 512000),
  cover_type text CHECK (cover_type IS NULL OR cover_type IN ('image/jpeg', 'image/png', 'image/webp')),
  CHECK ((cover IS NULL) = (cover_type IS NULL)),
  CHECK (finished_on IS NULL OR started_on IS NULL OR finished_on >= started_on)
);
CREATE INDEX books_finished ON books (finished_on) WHERE status = 'read';

CREATE TABLE inventory_objects (
  item_id uuid PRIMARY KEY REFERENCES items (id) ON DELETE CASCADE,
  category text NOT NULL DEFAULT 'autre' CHECK (category IN (
    'electronique', 'informatique', 'electromenager', 'mobilier', 'outil', 'sport', 'vetement', 'bijou', 'art', 'vehicule',
    'musique', 'jeu', 'collection', 'autre')),
  room text CHECK (room IS NULL OR length(room) <= 100),
  collection text CHECK (collection IS NULL OR length(collection) <= 100),
  brand text CHECK (brand IS NULL OR length(brand) <= 100),
  model text CHECK (model IS NULL OR length(model) <= 200),
  serial text CHECK (serial IS NULL OR length(serial) <= 200),
  quantity integer NOT NULL DEFAULT 1 CHECK (quantity BETWEEN 1 AND 100000),
  purchased_on date,
  price_cents bigint CHECK (price_cents IS NULL OR price_cents BETWEEN 0 AND 10000000000),
  -- Valeur à déclarer à l'assureur (valeur à neuf ou estimée), pour la quantité entière.
  value_cents bigint CHECK (value_cents IS NULL OR value_cents BETWEEN 0 AND 10000000000),
  warranty_until date,
  -- La règle « Fin de garantie » ne prévient qu'une fois par date de fin.
  warranty_notified_for date,
  photo bytea CHECK (photo IS NULL OR octet_length(photo) <= 5242880),
  photo_type text CHECK (photo_type IS NULL OR photo_type IN ('image/jpeg', 'image/png', 'image/webp')),
  CHECK ((photo IS NULL) = (photo_type IS NULL))
);
CREATE INDEX inventory_objects_warranty ON inventory_objects (warranty_until) WHERE warranty_until IS NOT NULL;

CREATE TABLE wishes (
  item_id uuid PRIMARY KEY REFERENCES items (id) ON DELETE CASCADE,
  price_cents bigint CHECK (price_cents IS NULL OR price_cents BETWEEN 0 AND 10000000000),
  url text CHECK (url IS NULL OR (url ~ '^https?://' AND length(url) <= 1000)),
  priority text NOT NULL DEFAULT 'medium' CHECK (priority IN ('high', 'medium', 'low', 'someday')),
  category text CHECK (category IS NULL OR length(category) <= 100),
  -- « Je l'ai » : la date, et l'objet de l'inventaire qui en est né (s'il y en a un).
  obtained_on date,
  object_item_id uuid REFERENCES items (id) ON DELETE SET NULL
);

CREATE TABLE loans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Le livre ou l'objet prêté (ou emprunté).
  item_id uuid NOT NULL REFERENCES items (id) ON DELETE CASCADE,
  -- « out » : Alex prête ; « in » : on prête à Alex.
  direction text NOT NULL DEFAULT 'out' CHECK (direction IN ('out', 'in')),
  -- La fiche du CRM (élément `person`) ; sinon un nom tapé.
  person_item_id uuid REFERENCES items (id) ON DELETE SET NULL,
  person_name text NOT NULL CHECK (length(person_name) BETWEEN 1 AND 200),
  lent_on date NOT NULL,
  due_on date,
  returned_on date,
  task_item_id uuid REFERENCES items (id) ON DELETE SET NULL,
  -- La règle « Prêts en retard » ne prévient qu'une fois par date de retour.
  overdue_notified_for date,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (due_on IS NULL OR due_on >= lent_on),
  CHECK (returned_on IS NULL OR returned_on >= lent_on)
);
-- Un livre ou un objet n'est prêté qu'à une personne à la fois.
CREATE UNIQUE INDEX loans_open ON loans (item_id) WHERE returned_on IS NULL;
CREATE INDEX loans_due ON loans (due_on) WHERE returned_on IS NULL;

-- Objectifs de l'année (Hall of Fame, lot 6) : « livres lus » devient mesurable.
ALTER TABLE life_goals DROP CONSTRAINT life_goals_metric_check;
ALTER TABLE life_goals ADD CONSTRAINT life_goals_metric_check CHECK (metric IN (
  'countries', 'new_countries', 'trips', 'tickets', 'sport_sessions', 'sport_km', 'trophies', 'bucket', 'books', 'manual'));
