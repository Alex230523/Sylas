-- 0030_photos_au_bord_des_voyages.sql
-- Pourquoi cette migration : une photo prise la veille du départ ou le
-- lendemain du retour, dans une ville du voyage (fuseau, vol de nuit, date
-- saisie de travers), était écartée sans rien dire. La lecture d'Immich compte
-- maintenant ces photos ; la fiche du voyage propose d'élargir ses dates.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué.

ALTER TABLE trips
  ADD COLUMN edge_photos_before integer NOT NULL DEFAULT 0 CHECK (edge_photos_before >= 0),
  ADD COLUMN edge_photos_after integer NOT NULL DEFAULT 0 CHECK (edge_photos_after >= 0);

COMMENT ON COLUMN trips.edge_photos_before IS 'Photos d''Immich de la veille du départ, prises dans une ville du voyage (dernière lecture).';
COMMENT ON COLUMN trips.edge_photos_after IS 'Photos d''Immich du lendemain du retour, prises dans une ville du voyage (dernière lecture).';
