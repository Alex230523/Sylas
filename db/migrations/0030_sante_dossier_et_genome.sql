-- 0030_sante_dossier_et_genome.sql
-- Pourquoi cette migration : la Santé se sépare en trois parties (tableau de
-- bord, dossier médical, génome). Il manquait la fiche de base (groupe
-- sanguin, allergies, contacts d'urgence…), les prises de sang et leur
-- historique, et une place pour les données génétiques brutes.
-- Tout ce qui dit quelque chose est chiffré (ADR 0024), avec un contexte
-- propre à la ligne et à la colonne ; seules les dates restent en clair.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué.

-- La fiche de base : une seule ligne, un JSON chiffré.
CREATE TABLE health_profile (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  data_enc text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Une prise de sang (ou toute analyse de laboratoire) : un élément au titre
-- générique, sa date, le soignant qui l'a demandée, le laboratoire et les notes chiffrés.
CREATE TABLE health_lab_reports (
  item_id uuid PRIMARY KEY REFERENCES items (id) ON DELETE CASCADE,
  taken_on date NOT NULL,
  practitioner_item_id uuid REFERENCES health_practitioners (person_item_id) ON DELETE SET NULL,
  lab_enc text,
  notes_enc text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX health_lab_reports_taken_on ON health_lab_reports (taken_on DESC);
CREATE TRIGGER health_lab_reports_updated_at BEFORE UPDATE ON health_lab_reports
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Une valeur d'une analyse : nom, valeur, unité et zone normale dans un JSON chiffré.
CREATE TABLE health_lab_results (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  report_item_id uuid NOT NULL REFERENCES health_lab_reports (item_id) ON DELETE CASCADE,
  position integer NOT NULL CHECK (position >= 0),
  data_enc text NOT NULL,
  UNIQUE (report_item_id, position)
);

-- Le génome : le fichier brut d'un test (23andMe, AncestryDNA, MyHeritage…),
-- réduit à « rsid génotype » par ligne, compressé puis chiffré. Une seule ligne.
CREATE TABLE health_genome (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  provider_enc text NOT NULL,
  tested_on date,
  snp_count integer NOT NULL CHECK (snp_count > 0),
  genotypes_enc text NOT NULL,
  uploaded_at timestamptz NOT NULL DEFAULT now()
);

-- Les marqueurs qu'Alex suit : rsid, libellé et note chiffrés, génotype lu
-- dans le fichier au moment de l'ajout (ou d'un nouveau fichier), chiffré aussi.
CREATE TABLE health_genome_markers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rsid_enc text NOT NULL,
  label_enc text,
  note_enc text,
  genotype_enc text,
  created_at timestamptz NOT NULL DEFAULT now()
);
