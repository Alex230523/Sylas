-- 0040_voyages_partages.sql
-- Pourquoi cette migration : l'espace « Vacances » des proches (lot 16).
-- Alex partage un voyage avec les proches qui en sont ; ils en voient
-- l'itinéraire, la checklist et les photos, et, en écriture, ils ajoutent et
-- cochent des choses à préparer. Ni budget, ni dépenses, ni carnet.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué.

CREATE TABLE trip_members (
  trip_item_id uuid NOT NULL REFERENCES items (id) ON DELETE CASCADE,
  -- Retirer un proche, ou supprimer le voyage, efface le partage.
  user_id text NOT NULL REFERENCES "user" (id) ON DELETE CASCADE,
  added_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (trip_item_id, user_id)
);
CREATE INDEX trip_members_user_idx ON trip_members (user_id);
