-- Atlas, lot 14 : le détail d'un souhait de voyage.
--
-- Un souhait est un lieu (`places.presence = 'wishlist'`). Cette table garde ce qu'Alex en dit pour comparer ses
-- projets : priorité, saison, année visée, durée, budget, épargne, ce qu'il veut y faire. Elle garde aussi le fil
-- « souhait → voyage prévu » (le jour du souhait, le voyage qui en est né et son jour) ; « réalisé » ne s'écrit
-- pas : il se lit dans les jours de visite du lieu.
-- La ligne survit au changement de statut du lieu, pour que l'historique reste lisible une fois le voyage fait.
-- Migration additive ; retour en arrière : DROP TABLE travel_wishes (l'ancien code l'ignore).
CREATE TABLE travel_wishes (
  place_id uuid PRIMARY KEY REFERENCES places(item_id) ON DELETE CASCADE,
  -- 1 : haute, 2 : moyenne, 3 : basse.
  priority smallint CHECK (priority BETWEEN 1 AND 3),
  season text CHECK (season IN ('spring', 'summer', 'autumn', 'winter')),
  target_year integer CHECK (target_year BETWEEN 2000 AND 2100),
  days integer CHECK (days BETWEEN 1 AND 365),
  budget_cents bigint CHECK (budget_cents >= 0),
  saved_cents bigint CHECK (saved_cents >= 0),
  activities text CHECK (length(activities) <= 2000),
  wished_on date NOT NULL,
  trip_id uuid REFERENCES trips(item_id) ON DELETE SET NULL,
  planned_on date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX travel_wishes_trip_idx ON travel_wishes (trip_id) WHERE trip_id IS NOT NULL;
CREATE TRIGGER travel_wishes_updated_at BEFORE UPDATE ON travel_wishes FOR EACH ROW EXECUTE FUNCTION set_updated_at();
