-- Plan unique 39 : Sport — aperçu, doublons Apple Santé / Garmin, matériel relié à l'inventaire.

-- La même activité arrive parfois deux fois dans Apple Santé (la montre Garmin
-- par Garmin Connect, et l'iPhone ou une autre app) sous deux identifiants.
-- La seconde est rattachée à la première : son identifiant est gardé ici pour
-- qu'un nouvel envoi ne la recrée pas, et elle ne compte qu'une fois.
ALTER TABLE workouts ADD COLUMN health_alias_ids text[] NOT NULL DEFAULT '{}';
CREATE INDEX workouts_health_alias_ids ON workouts USING gin (health_alias_ids);

-- Un matériel de sport désigne l'objet de l'inventaire qu'il est, par son
-- identifiant d'élément (stable) : rien n'est recopié, l'objet reste unique.
-- Un objet retiré de l'inventaire garde le lien (le kilométrage aussi).
ALTER TABLE sport_equipment ADD COLUMN inventory_item_id uuid REFERENCES items (id) ON DELETE SET NULL;
CREATE UNIQUE INDEX sport_equipment_one_per_object ON sport_equipment (inventory_item_id)
  WHERE inventory_item_id IS NOT NULL AND retired_at IS NULL;
