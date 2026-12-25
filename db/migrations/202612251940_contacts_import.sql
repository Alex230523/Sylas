-- 202612251940_contacts_import.sql
-- Pourquoi cette migration : importer des contacts depuis un fichier Excel, CSV ou vCard. Chaque import garde ses
-- nombres (jamais le fichier, ni un nom), et une fiche créée sait de quel import elle vient : « Annuler l'import »
-- retire ce qu'il a créé, sauf ce qu'Alex a touché depuis.
-- Seulement additive : l'ancien code ignore la table et la colonne.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

CREATE TABLE crm_imports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  format text NOT NULL CHECK (format IN ('xlsx', 'csv', 'vcf')),
  in_icloud boolean NOT NULL DEFAULT false,
  created_count integer NOT NULL DEFAULT 0,
  completed_count integer NOT NULL DEFAULT 0,
  skipped_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  undone_at timestamptz
);

ALTER TABLE crm_people ADD COLUMN import_id uuid REFERENCES crm_imports (id) ON DELETE SET NULL;
CREATE INDEX crm_people_import ON crm_people (import_id) WHERE import_id IS NOT NULL;
