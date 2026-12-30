-- 202612301510_inventaire_logements.sql
-- Pourquoi cette migration : un onglet par logement dans Inventaire (30/12/2026, demande d'Alex). Chaque logement
-- qu'Alex utilise est une zone de rangement possible : « Chez moi », le Homestead, et tout bien de Finances coché
-- « J'utilise ce logement ». Un objet ou un consommable peut dire dans lequel il est rangé.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

-- Un logement est soit une des deux maisons du plan 3D, soit un bien de Finances ; jamais les deux.
ALTER TABLE inventory_objects
  ADD COLUMN lodging_site text CHECK (lodging_site IN ('home', 'homestead')),
  ADD COLUMN lodging_property_id uuid REFERENCES properties (item_id) ON DELETE SET NULL,
  ADD CONSTRAINT inventory_objects_one_lodging CHECK (num_nonnulls(lodging_site, lodging_property_id) <= 1);

ALTER TABLE consumables
  ADD COLUMN lodging_site text CHECK (lodging_site IN ('home', 'homestead')),
  ADD COLUMN lodging_property_id uuid REFERENCES properties (item_id) ON DELETE SET NULL,
  ADD CONSTRAINT consumables_one_lodging CHECK (num_nonnulls(lodging_site, lodging_property_id) <= 1);

CREATE INDEX inventory_objects_lodging_property ON inventory_objects (lodging_property_id) WHERE lodging_property_id IS NOT NULL;
CREATE INDEX consumables_lodging_property ON consumables (lodging_property_id) WHERE lodging_property_id IS NOT NULL;
