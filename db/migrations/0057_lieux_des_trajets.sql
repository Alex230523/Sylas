-- 0057_lieux_des_trajets.sql
-- Pourquoi cette migration : lot 20, paquet « Exports ». Alex dépose
-- l'historique de ses trajets Uber et Bolt (export RGPD) pour que les villes
-- où il est allé rejoignent la grande carte des Voyages (17/12 : « villes sur
-- la carte », rien d'autre). Un lieu tiré des trajets porte la source
-- `rides` et une clé « rides|pays|ville », comme ceux des photos d'Immich, pour
-- qu'un export plus récent ne crée pas de doublon. Aucun montant n'est gardé.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué.

-- Les deux contraintes de 0020 n'ont pas de nom choisi : on les retrouve par leur définition.
DO $$
DECLARE
  name text;
BEGIN
  FOR name IN
    SELECT conname FROM pg_constraint
     WHERE conrelid = 'places'::regclass AND contype = 'c'
       AND (pg_get_constraintdef(oid) LIKE '%''booking''%' OR pg_get_constraintdef(oid) LIKE '%external_key IS NOT NULL%')
  LOOP
    EXECUTE format('ALTER TABLE places DROP CONSTRAINT %I', name);
  END LOOP;
END $$;

ALTER TABLE places
  ADD CONSTRAINT places_source_known CHECK (source IN ('manual', 'immich', 'booking', 'rides')),
  ADD CONSTRAINT places_key_with_source CHECK ((source IN ('immich', 'rides')) = (external_key IS NOT NULL));
