-- Ordre des rayons par liste de courses (ADR 0080) : dans chaque magasin, les rayons ne se suivent
-- pas dans le même ordre. Tableau vide : l'ordre habituel de SYLAS. Un rayon absent du tableau
-- vient après ceux qui y sont, dans l'ordre habituel.
ALTER TABLE shopping_lists ADD COLUMN aisle_order text[] NOT NULL DEFAULT '{}';
