-- 202612242009_contacts_details_prives.sql
-- Pourquoi cette migration : Communication V7, étape 14A (C4). Les champs complémentaires d'une fiche (surnom, enfants,
-- loisirs, première rencontre…), une ligne par valeur, et sa rubrique privée (notes, coordonnées bancaires), chiffrée.
-- Propre à SYLAS : rien ne part vers iCloud, un export, la recherche ou une IA.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

CREATE TABLE crm_person_facts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  person_item_id uuid NOT NULL REFERENCES crm_people (item_id) ON DELETE CASCADE,
  -- Un des champs de src/domains/crm/person-fields.ts.
  field text NOT NULL CHECK (field ~ '^[a-z_]{2,40}$'),
  value text NOT NULL CHECK (length(btrim(value)) BETWEEN 1 AND 500),
  -- Précision : niveau d'une langue, âge ou année, école et période.
  detail text CHECK (detail IS NULL OR length(btrim(detail)) BETWEEN 1 AND 200),
  is_primary boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX crm_person_facts_value ON crm_person_facts (person_item_id, field, lower(btrim(value)));
CREATE TRIGGER crm_person_facts_updated_at BEFORE UPDATE ON crm_person_facts FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE crm_person_secrets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  person_item_id uuid NOT NULL REFERENCES crm_people (item_id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('note', 'bank')),
  -- JSON chiffré, contexte « crm_person_secrets/<id> » : jamais un IBAN ni une note en clair dans la base.
  content_encrypted text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX crm_person_secrets_person ON crm_person_secrets (person_item_id, kind);
CREATE TRIGGER crm_person_secrets_updated_at BEFORE UPDATE ON crm_person_secrets FOR EACH ROW EXECUTE FUNCTION set_updated_at();
