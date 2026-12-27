-- 202612270017_finances_biens_immobiliers.sql
-- Pourquoi cette migration : demande d'Alex du 27/12/2026. Finances gagne une
-- partie « Biens immobiliers » : un appartement, une maison, un garage… qu'il
-- possède, qu'il loue, ou qu'il étudie avant d'acheter. Un bien est un élément
-- (`items.kind = 'property'`) : il se relie donc comme les autres à un contact,
-- un document, une tâche, une transaction. Ses baux (avec le contact qui loue)
-- et ses charges récurrentes ont leur table ; ce que le bien rapporte se
-- calcule à la lecture, rien n'est stocké en double (ADR 0068).
-- Aucun accord au rôle des proches : ces tables restent à Alex.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

CREATE TABLE properties (
  item_id uuid PRIMARY KEY REFERENCES items (id) ON DELETE CASCADE,
  kind text NOT NULL DEFAULT 'appartement'
    CHECK (kind IN ('appartement', 'maison', 'studio', 'kot', 'garage', 'commerce', 'terrain', 'autre')),
  -- Ce qu'Alex est pour ce bien : propriétaire, ou locataire (son propre bail).
  role text NOT NULL DEFAULT 'owner' CHECK (role IN ('owner', 'tenant')),
  -- « projet » : à l'étude, rien n'est signé ; « actif » : possédé ou loué ; « ancien » : vendu ou bail terminé.
  stage text NOT NULL DEFAULT 'projet' CHECK (stage IN ('projet', 'actif', 'ancien')),
  -- « J'utilise ce logement » : il n'est pas jugé sur ce qu'il rapporte, mais sur ce qu'il coûte.
  used_by_me boolean NOT NULL DEFAULT false,
  street text CHECK (street IS NULL OR length(street) <= 200),
  postal_code text CHECK (postal_code IS NULL OR length(postal_code) <= 20),
  city text CHECK (city IS NULL OR length(city) <= 100),
  country text NOT NULL DEFAULT 'BE' CHECK (country ~ '^[A-Z]{2}$'),
  region text CHECK (region IS NULL OR region IN ('bruxelles', 'wallonie', 'flandre')),
  surface_m2 numeric(8, 2) CHECK (surface_m2 IS NULL OR surface_m2 > 0),
  bedrooms smallint CHECK (bedrooms IS NULL OR bedrooms BETWEEN 0 AND 50),
  built_year smallint CHECK (built_year IS NULL OR built_year BETWEEN 1000 AND 2200),
  acquired_on date,
  -- Prix d'achat (ou prix demandé pour un projet) et frais d'acquisition, en centimes.
  price_cents bigint CHECK (price_cents IS NULL OR price_cents >= 0),
  fees_cents bigint CHECK (fees_cents IS NULL OR fees_cents >= 0),
  -- Estimation d'aujourd'hui, notée par Alex, et sa date.
  value_cents bigint CHECK (value_cents IS NULL OR value_cents >= 0),
  valued_on date,
  -- Loyer mensuel attendu quand aucun bail ne court (projet, logement vide).
  expected_rent_cents bigint CHECK (expected_rent_cents IS NULL OR expected_rent_cents >= 0),
  -- Part d'Alex dans le bien (indivision), en pour cent.
  share_pct numeric(5, 2) NOT NULL DEFAULT 100 CHECK (share_pct > 0 AND share_pct <= 100)
);

CREATE TABLE property_leases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties (item_id) ON DELETE CASCADE,
  kind text NOT NULL DEFAULT 'residence_principale'
    CHECK (kind IN ('residence_principale', 'courte_duree', 'etudiant', 'colocation', 'commercial', 'garage', 'autre')),
  -- L'autre partie : le locataire si Alex est propriétaire, le bailleur s'il est locataire.
  -- Une fiche des Contacts (personne ou organisation) quand elle existe, sinon un simple nom.
  counterpart_item_id uuid REFERENCES items (id) ON DELETE SET NULL,
  counterpart_name text CHECK (counterpart_name IS NULL OR length(trim(counterpart_name)) BETWEEN 1 AND 200),
  starts_on date NOT NULL,
  -- Fin prévue par le contrat (vide : durée indéterminée) et fin réelle (départ).
  ends_on date,
  ended_on date,
  rent_cents bigint NOT NULL CHECK (rent_cents >= 0),
  charges_cents bigint NOT NULL DEFAULT 0 CHECK (charges_cents >= 0),
  charges_kind text NOT NULL DEFAULT 'provision' CHECK (charges_kind IN ('provision', 'forfait')),
  deposit_cents bigint CHECK (deposit_cents IS NULL OR deposit_cents >= 0),
  deposit_kind text CHECK (deposit_kind IS NULL OR deposit_kind IN ('compte_bloque', 'garantie_bancaire', 'cpas', 'autre')),
  payment_day smallint CHECK (payment_day IS NULL OR payment_day BETWEEN 1 AND 31),
  notice_months smallint CHECK (notice_months IS NULL OR notice_months BETWEEN 0 AND 36),
  registered_on date,
  inventory_on date,
  notes text CHECK (notes IS NULL OR length(notes) <= 5000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_on IS NULL OR ends_on >= starts_on),
  CHECK (ended_on IS NULL OR ended_on >= starts_on)
);
CREATE INDEX property_leases_property ON property_leases (property_id, starts_on DESC);
CREATE INDEX property_leases_counterpart ON property_leases (counterpart_item_id) WHERE counterpart_item_id IS NOT NULL;
CREATE TRIGGER property_leases_updated_at BEFORE UPDATE ON property_leases
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE property_charges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties (item_id) ON DELETE CASCADE,
  label text NOT NULL CHECK (length(trim(label)) BETWEEN 1 AND 120),
  category text NOT NULL DEFAULT 'autre'
    CHECK (category IN ('taxe', 'assurance', 'copropriete', 'entretien', 'energie', 'eau', 'internet', 'gestion', 'pret', 'loyer', 'autre')),
  amount_cents bigint NOT NULL CHECK (amount_cents >= 0),
  period text NOT NULL DEFAULT 'an' CHECK (period IN ('mois', 'trimestre', 'an')),
  -- Charge payée par Alex puis refacturée au locataire : elle ne pèse pas sur ce que le bien rapporte.
  recoverable boolean NOT NULL DEFAULT false,
  starts_on date,
  ends_on date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_on IS NULL OR starts_on IS NULL OR ends_on >= starts_on)
);
CREATE INDEX property_charges_property ON property_charges (property_id);
CREATE TRIGGER property_charges_updated_at BEFORE UPDATE ON property_charges
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
