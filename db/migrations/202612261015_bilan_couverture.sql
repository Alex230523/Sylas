-- Atlas : la photo de couverture du bilan de l'année.
--
-- La couverture est celle d'un voyage de l'année (`trips.cover_asset_id`, une photo d'Immich). Sans choix d'Alex,
-- SYLAS prend le voyage qui a le plus de photos favorites. Alex peut choisir un autre voyage, ou aucune couverture.
-- Aucune photo n'est copiée : seul le choix est gardé.
-- Un voyage retiré de la base rend le choix automatique (ON DELETE SET NULL).
-- Migration additive ; retour en arrière : ALTER TABLE travel_year_reviews DROP COLUMN cover_trip_id, DROP COLUMN cover_hidden.
ALTER TABLE travel_year_reviews
  ADD COLUMN cover_trip_id uuid REFERENCES trips(item_id) ON DELETE SET NULL,
  ADD COLUMN cover_hidden boolean NOT NULL DEFAULT false;
