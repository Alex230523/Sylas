-- Atlas : la photo de couverture d'un lieu, choisie par Alex.
--
-- Sans choix, la fiche d'un lieu montre une photo prise sur place choisie par SYLAS (une favorite, sinon la plus
-- récente). Alex peut en choisir une autre parmi les photos prises ici : on garde seulement son identifiant
-- d'Immich, aucune photo n'est copiée. Un choix qui ne désigne plus une photo prise ici (photo détachée de son
-- voyage, lieu déplacé) est ignoré à la lecture : le choix automatique reprend.
-- Les proches ne lisent pas cette colonne : rien n'est accordé au rôle `sylas_member`.
-- Migration additive ; retour en arrière : ALTER TABLE places DROP COLUMN cover_asset_id.
ALTER TABLE places
  ADD COLUMN cover_asset_id text CHECK (cover_asset_id IS NULL OR cover_asset_id ~ '^[0-9a-f-]{36}$');
