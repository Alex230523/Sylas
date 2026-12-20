-- Plan unique 35 : doublons de contacts, fusion avec accord, annulation.

-- Une fiche fusionnée dans une autre : archivée, mais gardée (vCard, notes, liens d'origine) pour pouvoir
-- annuler. Si sa fiche iCloud n'a pas été supprimée, la synchronisation la reconnaît ainsi et ne la
-- fait pas revenir.
ALTER TABLE crm_people ADD COLUMN merged_into uuid REFERENCES crm_people (item_id) ON DELETE SET NULL;
CREATE INDEX crm_people_merged_into ON crm_people (merged_into) WHERE merged_into IS NOT NULL;

-- Les paires qu'Alex a examinées : « ignorer » ne les propose plus, « reporter » jusqu'à une date.
CREATE TABLE crm_duplicate_decisions (
  person_a uuid NOT NULL REFERENCES crm_people (item_id) ON DELETE CASCADE,
  person_b uuid NOT NULL REFERENCES crm_people (item_id) ON DELETE CASCADE,
  decision text NOT NULL CHECK (decision IN ('ignored', 'postponed')),
  until date,
  decided_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (person_a, person_b),
  CHECK (person_a < person_b),
  CHECK ((decision = 'postponed') = (until IS NOT NULL))
);

-- Une fusion : ce qu'étaient les deux fiches avant, et ce qui a été déplacé, pour l'annuler.
CREATE TABLE crm_merges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kept_item_id uuid NOT NULL REFERENCES crm_people (item_id) ON DELETE CASCADE,
  merged_item_id uuid NOT NULL REFERENCES crm_people (item_id) ON DELETE CASCADE,
  -- Champs de la fiche gardée avant la fusion.
  kept_before jsonb NOT NULL,
  -- La fiche fusionnée telle qu'elle était : champs, vCard, carnet, adresse et ETag chez iCloud.
  merged_snapshot jsonb NOT NULL,
  -- Lignes déplacées ou copiées vers la fiche gardée (identifiants par table).
  moved jsonb NOT NULL,
  remote_delete boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  undone_at timestamptz,
  CHECK (kept_item_id <> merged_item_id)
);
CREATE INDEX crm_merges_kept ON crm_merges (kept_item_id, created_at DESC);
CREATE INDEX crm_merges_merged ON crm_merges (merged_item_id, created_at DESC);
-- Une fiche n'est fusionnée qu'une fois à la fois.
CREATE UNIQUE INDEX crm_merges_active ON crm_merges (merged_item_id) WHERE undone_at IS NULL;
