-- Lot 03 · Santé (docs/cahier-des-charges/sante.md, src/domains/health, ADR 0024).
--
-- Zone sensible. Tout ce qui dit quelque chose de la santé d'Alex est chiffré
-- par l'application (colonnes *_enc : AES-256-GCM, contexte propre à la ligne
-- et à la colonne, ADR 0007) : un dump de la base ne révèle ni traitement, ni
-- problème de santé, ni motif de rendez-vous. Ces champs ne sont donc pas
-- cherchables, et c'est voulu.
--
-- Les éléments (items, kind health_record) portent un titre GÉNÉRIQUE
-- (« Traitement », « Vaccin », « Rendez-vous médical »…) : la recherche ⌘K,
-- les liens et le journal ne disent rien. Seul un complément qu'Alex ne marque
-- pas « discret » garde son nom en clair (liste de courses, tâche « Racheter »).

CREATE TABLE health_treatments (
  item_id uuid PRIMARY KEY REFERENCES items (id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('supplement', 'medication')),
  -- Nom (chiffré). Contexte : health:treatment:<item_id>:name.
  name_enc text NOT NULL,
  -- Posologie et consignes en texte libre (chiffrées). Contexte : health:treatment:<item_id>:details.
  details_enc text,
  -- Discret : le nom n'apparaît jamais hors de la zone santé.
  discreet boolean NOT NULL DEFAULT true,
  unit text NOT NULL DEFAULT 'comprime'
    CHECK (unit IN ('comprime', 'gelule', 'goutte', 'ml', 'sachet', 'dose', 'application')),
  -- Quantité par prise, dans l'unité ci-dessus.
  dose numeric(8, 2) NOT NULL DEFAULT 1 CHECK (dose > 0),
  -- Heures de prise (HH:MM, heure de Bruxelles). Vide = « au besoin », sans rappel.
  times text[] NOT NULL DEFAULT '{}' CHECK (cardinality(times) <= 8),
  -- Jours de la semaine (0 = lundi … 6 = dimanche). Vide = tous les jours.
  weekdays smallint[] NOT NULL DEFAULT '{}' CHECK (weekdays <@ ARRAY[0, 1, 2, 3, 4, 5, 6]::smallint[]),
  starts_on date NOT NULL,
  ends_on date,
  -- Stock restant (dans l'unité) et seuil sous lequel la règle « Rappels de prise et stock » prévient.
  stock numeric(10, 2) CHECK (stock IS NULL OR stock >= 0),
  low_stock_threshold numeric(10, 2) CHECK (low_stock_threshold IS NULL OR low_stock_threshold >= 0),
  -- Quand la règle a traité le stock bas en cours (tâche « Racheter », ligne de
  -- courses). Remis à NULL quand le stock repasse au-dessus du seuil : une
  -- seule alerte par épisode, même si la tâche est cochée avant le rachat.
  low_stock_handled_at timestamptz,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_on IS NULL OR ends_on >= starts_on)
);
CREATE TRIGGER health_treatments_updated_at BEFORE UPDATE ON health_treatments
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Une prise (ou une prise sautée). slot_at : l'heure prévue du créneau, ou
-- l'heure réelle pour une prise « au besoin ».
CREATE TABLE health_intakes (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  treatment_item_id uuid NOT NULL REFERENCES health_treatments (item_id) ON DELETE CASCADE,
  slot_at timestamptz NOT NULL,
  status text NOT NULL CHECK (status IN ('taken', 'skipped')),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (treatment_item_id, slot_at)
);
CREATE INDEX health_intakes_slot ON health_intakes (slot_at);

-- Problèmes de santé et leur historique.
CREATE TABLE health_conditions (
  item_id uuid PRIMARY KEY REFERENCES items (id) ON DELETE CASCADE,
  title_enc text NOT NULL,
  notes_enc text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'resolved')),
  started_on date,
  ended_on date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ended_on IS NULL OR started_on IS NULL OR ended_on >= started_on)
);
CREATE TRIGGER health_conditions_updated_at BEFORE UPDATE ON health_conditions
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Médecins et soignants : une personne du CRM (ses coordonnées restent dans
-- les contacts iCloud), avec sa spécialité chiffrée (elle en dit long).
CREATE TABLE health_practitioners (
  person_item_id uuid PRIMARY KEY REFERENCES items (id) ON DELETE CASCADE,
  specialty_enc text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Rendez-vous médicaux. L'événement d'Apple Calendar (titre neutre choisi par
-- Alex) est un élément de l'agenda, relié ici ; le motif et les notes restent chiffrés.
CREATE TABLE health_appointments (
  item_id uuid PRIMARY KEY REFERENCES items (id) ON DELETE CASCADE,
  starts_at timestamptz NOT NULL,
  practitioner_item_id uuid REFERENCES items (id) ON DELETE SET NULL,
  reason_enc text,
  notes_enc text,
  event_item_id uuid REFERENCES items (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX health_appointments_start ON health_appointments (starts_at);
CREATE TRIGGER health_appointments_updated_at BEFORE UPDATE ON health_appointments
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Vaccins, avec la date du prochain rappel.
CREATE TABLE health_vaccines (
  item_id uuid PRIMARY KEY REFERENCES items (id) ON DELETE CASCADE,
  name_enc text NOT NULL,
  given_on date NOT NULL,
  next_due_on date,
  notes_enc text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (next_due_on IS NULL OR next_due_on > given_on)
);
CREATE TRIGGER health_vaccines_updated_at BEFORE UPDATE ON health_vaccines
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Liste de courses (dans SYLAS seulement, choix d'Alex au lot 3). Un
-- complément non discret en stock bas y est ajouté par la règle « Rappels de
-- prise et stock », une seule fois tant que la ligne n'est pas cochée.
CREATE TABLE shopping_list_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  label text NOT NULL CHECK (length(trim(label)) BETWEEN 1 AND 200),
  quantity text CHECK (quantity IS NULL OR length(quantity) <= 60),
  treatment_item_id uuid REFERENCES health_treatments (item_id) ON DELETE SET NULL,
  added_by text NOT NULL DEFAULT 'owner' CHECK (added_by IN ('owner', 'automation')),
  done_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX shopping_list_items_open ON shopping_list_items (created_at) WHERE done_at IS NULL;
CREATE UNIQUE INDEX shopping_list_items_open_treatment ON shopping_list_items (treatment_item_id)
  WHERE done_at IS NULL AND treatment_item_id IS NOT NULL;
