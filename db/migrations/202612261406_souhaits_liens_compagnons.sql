-- Atlas : les liens et les compagnons d'un souhait de voyage.
--
-- Deux petites listes attachées à un souhait (`travel_wishes`) :
--   - des liens qu'Alex garde pour ce projet (une adresse http ou https, un libellé facultatif) ;
--   - les personnes de son carnet avec qui il voudrait y aller. Notées par lui seulement ; quand le souhait devient
--     un voyage, elles deviennent ses accompagnants.
-- Les deux suivent le souhait : effacées avec lui (ON DELETE CASCADE), déplacées avec lui quand deux fiches d'un
-- lieu fusionnent (ON UPDATE CASCADE : la fusion change `travel_wishes.place_id`).
-- Les proches ne lisent pas ces tables : rien n'est accordé au rôle `sylas_member`.
-- Migration additive ; retour en arrière : DROP TABLE travel_wish_links, travel_wish_companions.
CREATE TABLE travel_wish_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  place_id uuid NOT NULL REFERENCES travel_wishes (place_id) ON DELETE CASCADE ON UPDATE CASCADE,
  url text NOT NULL CHECK (url ~ '^https?://' AND length(url) <= 2000),
  label text CHECK (label IS NULL OR length(label) <= 200),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (place_id, url)
);
CREATE INDEX travel_wish_links_place ON travel_wish_links (place_id, created_at);

-- `id` : la fusion de deux fiches du carnet note les lignes qu'elle déplace pour pouvoir s'annuler.
CREATE TABLE travel_wish_companions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  place_id uuid NOT NULL REFERENCES travel_wishes (place_id) ON DELETE CASCADE ON UPDATE CASCADE,
  person_id uuid NOT NULL REFERENCES crm_people (item_id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (place_id, person_id)
);
CREATE INDEX travel_wish_companions_person ON travel_wish_companions (person_id);
