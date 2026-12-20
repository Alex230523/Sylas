-- Plan unique 38 : assurance de l'employeur et suivi des remboursements.

-- Une fiche de couverture née d'un contrat de travail : « à confirmer » tant
-- qu'Alex n'a pas vérifié les garanties (dans l'annexe ou à la main) ; « terminée »
-- quand un nouveau contrat la remplace. Les fiches existantes restent actives.
ALTER TABLE document_coverages
  ADD COLUMN origin text NOT NULL DEFAULT 'document' CHECK (origin IN ('document', 'employment')),
  ADD COLUMN activation text NOT NULL DEFAULT 'active' CHECK (activation IN ('pending', 'active', 'ended')),
  ADD COLUMN annex_document_id uuid REFERENCES document_coverages (document_item_id) ON DELETE SET NULL,
  ADD CONSTRAINT document_coverages_annex_other CHECK (annex_document_id IS NULL OR annex_document_id <> document_item_id);

-- Ce que SYLAS a relevé dans un contrat de travail au dépôt : les mentions d'une
-- assurance collective et les annexes citées, avec leur page (JSON chiffré,
-- `document:<id>:coverage-hint`). Une proposition, jamais une garantie.
CREATE TABLE coverage_hints (
  document_item_id uuid PRIMARY KEY REFERENCES documents (item_id) ON DELETE CASCADE,
  -- proposed : à examiner ; accepted : fiche à confirmer créée ; dismissed : écartée ;
  -- duplicate : même fichier qu'un contrat déjà relevé.
  status text NOT NULL CHECK (status IN ('proposed', 'accepted', 'dismissed', 'duplicate')),
  data_enc text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Une demande de remboursement : le fait, la garantie, la clause de délai et les
-- justificatifs sont chiffrés (`coverage-claim:<id>:data`). En clair : l'état,
-- la date limite calculée (celle du rappel, que l'agenda montre de toute façon
-- sous un titre neutre) et la tâche de rappel.
CREATE TABLE coverage_claims (
  id uuid PRIMARY KEY,
  coverage_document_id uuid NOT NULL REFERENCES document_coverages (document_item_id) ON DELETE CASCADE,
  status text NOT NULL CHECK (status IN ('to_prepare', 'sent', 'info_requested', 'reimbursed', 'refused')),
  deadline_on date,
  reminder_task_id uuid REFERENCES items (id) ON DELETE SET NULL,
  -- Alex a annulé le rappel : aucun recalcul ne le recrée.
  reminder_cancelled boolean NOT NULL DEFAULT false,
  data_enc text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX coverage_claims_coverage ON coverage_claims (coverage_document_id);
