-- Communication V7, étape 04 (C3) : l'annuaire des contacts.
-- Favoris (distincts de « importante » et de l'importance d'un mail), réglages de l'annuaire (grille ou liste,
-- colonnes, champs des cartes, tri) et listes de contacts manuelles ou dynamiques, indépendantes des projets.
-- Additive : aucune donnée existante n'est modifiée ; supprimer une liste ne supprime aucun contact.

ALTER TABLE crm_people ADD COLUMN favorite_at timestamptz;
CREATE INDEX crm_people_favorite_idx ON crm_people (favorite_at) WHERE favorite_at IS NOT NULL;

CREATE TABLE crm_directory_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  layout text NOT NULL DEFAULT 'grid' CHECK (layout IN ('grid', 'list')),
  sort text NOT NULL DEFAULT 'name'
    CHECK (sort IN ('name', 'first_name', 'last_exchange', 'last_met', 'recent', 'birthday')),
  list_columns text[] NOT NULL DEFAULT ARRAY['organization', 'project', 'relation', 'city', 'last_exchange', 'next_meeting'],
  card_fields text[] NOT NULL DEFAULT ARRAY['tags', 'contact', 'last_exchange', 'city'],
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER crm_directory_settings_updated_at BEFORE UPDATE ON crm_directory_settings
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE crm_lists (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  kind text NOT NULL CHECK (kind IN ('manual', 'dynamic')),
  -- Liste dynamique : une règle lisible ({ "match": "all" | "any", "conditions": [...] }), recalculée à chaque lecture.
  rule jsonb CHECK ((kind = 'dynamic') = (rule IS NOT NULL)),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX crm_lists_name_idx ON crm_lists (lower(btrim(name)));
CREATE TRIGGER crm_lists_updated_at BEFORE UPDATE ON crm_lists FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Un identifiant propre à chaque adhésion : la fusion de deux fiches la déplace et son annulation la rend.
CREATE TABLE crm_list_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  list_id uuid NOT NULL REFERENCES crm_lists (id) ON DELETE CASCADE,
  person_id uuid NOT NULL REFERENCES crm_people (item_id) ON DELETE CASCADE,
  added_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (list_id, person_id)
);
CREATE INDEX crm_list_members_person_idx ON crm_list_members (person_id);
