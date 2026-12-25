-- Atlas, lot 15 : la fiche d'une destination — favori et note d'Alex.
--
-- Deux colonnes sur `places` : un lieu favori (oui ou non) et une note de 1 à 5, donnée par Alex seulement.
-- SYLAS n'en déduit rien et ne les remplit jamais lui-même (un import ne les touche pas).
-- Les proches ne les lisent pas : aucune colonne n'est accordée au rôle `sylas_member`.
-- Migration additive ; retour en arrière : ALTER TABLE places DROP COLUMN favorite, DROP COLUMN rating.
ALTER TABLE places
  ADD COLUMN favorite boolean NOT NULL DEFAULT false,
  ADD COLUMN rating smallint CHECK (rating BETWEEN 1 AND 5);
