-- Atlas, lot 11 : les couleurs de la carte des Voyages, choisies par Alex.
--
-- Une couleur par statut de lieu (visité, visité sans date, prévu, à confirmer, souhait), prise dans une
-- palette fermée du design system : SYLAS ne garde que le nom de la couleur, jamais un code libre, pour que le
-- thème clair et le thème sombre restent lisibles. Une seule ligne ; sans ligne, les couleurs d'origine.
-- Migration additive ; retour en arrière : DROP TABLE travel_map_settings (l'ancien code l'ignore).
CREATE TABLE travel_map_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  -- { "visited": "bleu", "wishlist": "ambre", … } : seulement les statuts changés.
  colors jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(colors) = 'object' AND length(colors::text) <= 400),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER travel_map_settings_updated_at BEFORE UPDATE ON travel_map_settings FOR EACH ROW EXECUTE FUNCTION set_updated_at();
