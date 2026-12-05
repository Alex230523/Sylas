-- Lot 12B · Objets dans les meubles, catégories à deux niveaux, déménagement (ADR 0040).
--
-- - les CATÉGORIES des objets deviennent une liste à deux niveaux qu'Alex
--   modifie (Antiquité › Horlogerie, Mobilier › Tables…). Les 14 catégories
--   du lot 8 deviennent les premières lignes (leur code est gardé), plus
--   « Antiquité » et « Utilitaire » ;
-- - un OBJET a ses mesures (pour la place qu'il prend sur une étagère) et peut
--   être « fragile » (emballé seul au déménagement) ;
-- - un MEUBLE du plan a une forme (bibliothèque, commode, table, siège, lit) et
--   peut ÊTRE un objet de l'inventaire (la commode Louis XV, avec sa valeur),
--   une fois chez moi et une fois au Homestead ;
-- - les placements (lot 12) servent aussi aux objets : rien à ajouter.

CREATE TABLE object_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Vide : une catégorie ; rempli : une sous-catégorie (deux niveaux, pas plus).
  parent_id uuid REFERENCES object_categories (id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
  -- Code des catégories d'origine (lot 8), gardé pour les événements et les filtres.
  code text UNIQUE CHECK (code IS NULL OR code ~ '^[a-z]+$'),
  position integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX object_categories_name ON object_categories (coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name));

-- Deux niveaux au plus : une sous-catégorie n'a pas d'enfant.
CREATE FUNCTION object_categories_two_levels() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.parent_id IS NOT NULL AND EXISTS (SELECT 1 FROM object_categories WHERE id = NEW.parent_id AND parent_id IS NOT NULL) THEN
    RAISE EXCEPTION 'une sous-catégorie ne peut pas avoir de sous-catégorie';
  END IF;
  IF NEW.parent_id IS NOT NULL AND EXISTS (SELECT 1 FROM object_categories WHERE parent_id = NEW.id) THEN
    RAISE EXCEPTION 'une catégorie qui a des sous-catégories reste au premier niveau';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER object_categories_two_levels BEFORE INSERT OR UPDATE ON object_categories
  FOR EACH ROW EXECUTE FUNCTION object_categories_two_levels();

INSERT INTO object_categories (name, code, position) VALUES
  ('Antiquité', 'antiquite', 1),
  ('Art, décoration', 'art', 2),
  ('Mobilier', 'mobilier', 3),
  ('Utilitaire', 'utilitaire', 4),
  ('Électronique', 'electronique', 5),
  ('Informatique', 'informatique', 6),
  ('Électroménager', 'electromenager', 7),
  ('Outil', 'outil', 8),
  ('Sport', 'sport', 9),
  ('Vêtement', 'vetement', 10),
  ('Bijou, montre', 'bijou', 11),
  ('Véhicule, vélo', 'vehicule', 12),
  ('Instrument de musique', 'musique', 13),
  ('Jeu, console', 'jeu', 14),
  ('Objet de collection', 'collection', 15),
  ('Autre', 'autre', 16);

INSERT INTO object_categories (parent_id, name, position)
SELECT p.id, s.name, s.position
  FROM object_categories p
  JOIN (VALUES
    ('antiquite', 'Mobilier ancien', 1), ('antiquite', 'Horlogerie', 2), ('antiquite', 'Céramique et porcelaine', 3),
    ('antiquite', 'Argenterie', 4), ('antiquite', 'Objets de curiosité', 5), ('antiquite', 'Tableaux anciens', 6),
    ('art', 'Peinture', 1), ('art', 'Sculpture', 2), ('art', 'Photographie', 3), ('art', 'Affiches et estampes', 4), ('art', 'Décoration', 5),
    ('mobilier', 'Tables', 1), ('mobilier', 'Assises', 2), ('mobilier', 'Rangements', 3), ('mobilier', 'Lits', 4), ('mobilier', 'Luminaires', 5),
    ('utilitaire', 'Cuisine', 1), ('utilitaire', 'Ménage', 2), ('utilitaire', 'Rangement', 3), ('utilitaire', 'Jardin', 4)
  ) AS s (code, name, position) ON s.code = p.code;

-- ── Objets ──────────────────────────────────────────────────────────

ALTER TABLE inventory_objects DROP CONSTRAINT inventory_objects_category_check;
ALTER TABLE inventory_objects ADD CONSTRAINT inventory_objects_category_check CHECK (category IN (
  'electronique', 'informatique', 'electromenager', 'mobilier', 'outil', 'sport', 'vetement', 'bijou', 'art', 'vehicule',
  'musique', 'jeu', 'collection', 'autre', 'antiquite', 'utilitaire'));

ALTER TABLE inventory_objects
  -- La catégorie choisie (premier ou second niveau) ; `category` garde le code de sa catégorie de premier niveau.
  ADD COLUMN category_id uuid REFERENCES object_categories (id) ON DELETE SET NULL,
  ADD COLUMN width_cm numeric(6, 1) CHECK (width_cm IS NULL OR width_cm BETWEEN 0.5 AND 2000),
  ADD COLUMN height_cm numeric(6, 1) CHECK (height_cm IS NULL OR height_cm BETWEEN 0.5 AND 2000),
  ADD COLUMN depth_cm numeric(6, 1) CHECK (depth_cm IS NULL OR depth_cm BETWEEN 0.5 AND 2000),
  -- Emballé seul au déménagement.
  ADD COLUMN fragile boolean NOT NULL DEFAULT false;

UPDATE inventory_objects o SET category_id = c.id FROM object_categories c WHERE c.code = o.category;
CREATE INDEX inventory_objects_category ON inventory_objects (category_id);

-- ── Meubles ─────────────────────────────────────────────────────────

ALTER TABLE homestead_parts
  -- Forme d'un meuble : ce que la 3D dessine.
  ADD COLUMN furniture_style text CHECK (furniture_style IS NULL OR furniture_style IN ('bookcase', 'cabinet', 'table', 'seat', 'bed', 'other')),
  -- Le meuble est cet objet de l'inventaire (valeur, photo, catégorie, facture) : rien n'est recopié.
  -- Un objet est un meuble au plus par maison : sa place aujourd'hui et sa place prévue (le déménagement).
  ADD COLUMN object_id uuid REFERENCES inventory_objects (item_id) ON DELETE SET NULL,
  ADD CONSTRAINT homestead_parts_furniture_fields CHECK (kind = 'furniture' OR (furniture_style IS NULL AND object_id IS NULL)),
  ADD CONSTRAINT homestead_parts_object_site UNIQUE (object_id, site);

UPDATE homestead_parts SET furniture_style = 'bookcase' WHERE kind = 'furniture';
