-- 202612241421_atlas_pin_traveler.sql
-- Pourquoi cette migration : atlas personnel (24/12/2026). Alex importe ses exports Pin Traveler (épingles,
-- lieux, voyages) pour que sa carte existe sans Immich ni NAS. Trois besoins :
--   1. un lieu peut venir de Pin Traveler (`source = 'pin_traveler'`) et être un pays ou une région, pas
--      seulement une ville ;
--   2. une épingle sans visite datée n'est ni « visitée » ni « prévue » : elle porte une présence
--      (`presence`) — à confirmer, confirmée par Alex sans date, ou souhait ;
--   3. chaque import est un lot : ses fichiers (empreinte), ce qu'il a créé, rapproché ou changé, avec l'état
--      d'avant et d'après, pour reconnaître un réimport et annuler un lot sans toucher au reste.
--   4. un voyage a des accompagnants (une personne du carnet, pour tout le voyage ou une étape), notés par Alex
--      seulement : un mail, une photo ou un événement commun ne prouvent pas un séjour partagé ;
--   5. « Mon année en voyages » se recalcule à chaque lecture ; seuls les choix d'Alex sont gardés (ordre des
--      séquences, séquences masquées, titre, conclusion), pour qu'un recalcul ne les efface pas.
-- Les exports n'ont aucun identifiant stable : l'empreinte d'une ligne (pays, nom, position) en tient lieu.
-- Le numéro de ligne ne sert qu'au diagnostic.
-- Retour arrière (à la main, si la migration doit être défaite avant d'être partie sur main) :
--   DROP TABLE travel_year_reviews, trip_companions, travel_import_refs, travel_import_files, travel_import_batches;
--   ALTER TABLE places DROP COLUMN presence;  puis remettre les deux contraintes de 0020 et 0057.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

-- La contrainte de sorte de 0020 n'a pas de nom choisi : on la retrouve par sa définition.
DO $$
DECLARE
  name text;
BEGIN
  FOR name IN
    SELECT conname FROM pg_constraint
     WHERE conrelid = 'places'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%''lodging''%'
  LOOP
    EXECUTE format('ALTER TABLE places DROP CONSTRAINT %I', name);
  END LOOP;
END $$;

ALTER TABLE places
  DROP CONSTRAINT places_source_known,
  ADD CONSTRAINT places_kind_known CHECK (kind IN ('city', 'venue', 'lodging', 'transport', 'nature', 'other', 'country', 'region')),
  ADD CONSTRAINT places_source_known CHECK (source IN ('manual', 'immich', 'booking', 'rides', 'pin_traveler')),
  -- NULL : la présence se lit dans les jours de visite, comme avant.
  ADD COLUMN presence text CHECK (presence IS NULL OR presence IN ('to_confirm', 'confirmed', 'wishlist'));

CREATE TABLE travel_import_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source text NOT NULL CHECK (source IN ('pin_traveler')),
  mode text NOT NULL DEFAULT 'manual' CHECK (mode IN ('manual', 'watched_folder')),
  created_at timestamptz NOT NULL DEFAULT now(),
  undone_at timestamptz,
  -- Les choix d'Alex dans l'aperçu (confirmation des lieux sans date, exceptions, doublons tranchés).
  options jsonb NOT NULL DEFAULT '{}'::jsonb,
  -- Des comptes seulement (créés, rapprochés, mis à jour, rejetés).
  summary jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX travel_import_batches_recent ON travel_import_batches (created_at DESC);

CREATE TABLE travel_import_files (
  batch_id uuid NOT NULL REFERENCES travel_import_batches (id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('pins', 'places', 'trips')),
  name text NOT NULL CHECK (length(name) <= 200),
  -- Empreinte du fichier tel quel, et de son contenu trié (un export réordonné se reconnaît).
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  content_key text NOT NULL CHECK (content_key ~ '^[0-9a-f]{64}$'),
  data_rows integer NOT NULL CHECK (data_rows >= 0),
  PRIMARY KEY (batch_id, kind, sha256)
);
CREATE INDEX travel_import_files_sha ON travel_import_files (sha256);

CREATE TABLE travel_import_refs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id uuid NOT NULL REFERENCES travel_import_batches (id) ON DELETE CASCADE,
  -- `place` et `trip` : identifiant de l'élément ; `stop` : identifiant de l'étape ; `link` : identifiant du lien
  -- « mentionne » entre un voyage et un lieu nommé dans la note d'une étape.
  entity text NOT NULL CHECK (entity IN ('place', 'trip', 'stop', 'link')),
  entity_id uuid NOT NULL,
  fingerprint text NOT NULL CHECK (length(fingerprint) <= 600),
  outcome text NOT NULL CHECK (outcome IN ('created', 'matched', 'updated')),
  -- La ligne telle que la source la donne (libellés d'origine, compteurs, distance au domicile).
  source_fields jsonb NOT NULL DEFAULT '{}'::jsonb,
  -- Ce que le lot a changé : l'état d'avant (pour le rendre) et d'après (pour savoir si Alex y a touché depuis).
  before jsonb,
  after jsonb,
  line integer
);
CREATE INDEX travel_import_refs_fingerprint ON travel_import_refs (fingerprint);
CREATE INDEX travel_import_refs_entity ON travel_import_refs (entity, entity_id);
CREATE INDEX travel_import_refs_batch ON travel_import_refs (batch_id);

-- Accompagnants d'un voyage : une confirmation d'Alex, jamais une déduction. `stop_id` NULL : tout le voyage.
CREATE TABLE trip_companions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id uuid NOT NULL REFERENCES trips (item_id) ON DELETE CASCADE,
  person_id uuid NOT NULL REFERENCES crm_people (item_id) ON DELETE CASCADE,
  stop_id uuid REFERENCES trip_stops (id) ON DELETE CASCADE,
  confirmed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE NULLS NOT DISTINCT (trip_id, person_id, stop_id)
);
CREATE INDEX trip_companions_person ON trip_companions (person_id);

-- Les choix d'Alex pour le bilan d'une année. Le contenu lui-même n'est jamais gardé : il se recalcule.
CREATE TABLE travel_year_reviews (
  year smallint PRIMARY KEY CHECK (year BETWEEN 1850 AND 2200),
  sequence_order text[] NOT NULL DEFAULT '{}' CHECK (cardinality(sequence_order) <= 20),
  hidden text[] NOT NULL DEFAULT '{}' CHECK (cardinality(hidden) <= 20),
  title text CHECK (title IS NULL OR length(title) <= 200),
  conclusion text CHECK (conclusion IS NULL OR length(conclusion) <= 2000),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER travel_year_reviews_updated_at BEFORE UPDATE ON travel_year_reviews FOR EACH ROW EXECUTE FUNCTION set_updated_at();
