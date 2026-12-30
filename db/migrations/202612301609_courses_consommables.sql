-- Lien entre les courses et les consommables de l'inventaire (ADR 0080, demande d'Alex du 30/12/2026) :
-- un consommable qui passe sous son seuil arrive dans la liste de courses, sans magasin (« à ranger ») ;
-- à la fin des courses, l'article coché remet le stock à niveau. Une seule ligne ouverte par consommable.
-- Le consommable supprimé laisse la ligne sur la liste, comme un article ordinaire.
ALTER TABLE shopping_list_items ADD COLUMN consumable_item_id uuid REFERENCES consumables (item_id) ON DELETE SET NULL;

CREATE UNIQUE INDEX shopping_list_items_open_consumable ON shopping_list_items (consumable_item_id)
  WHERE done_at IS NULL AND consumable_item_id IS NOT NULL;
