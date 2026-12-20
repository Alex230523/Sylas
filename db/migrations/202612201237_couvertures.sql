-- Plan unique 37 : fiche de couverture d'un contrat (mutuelle, assurance), lue sur place.
--
-- Une fiche par document. Tout ce qu'elle dit (organisme, période, garanties,
-- exclusions, justificatifs, procédure, délais, avec la page et l'extrait d'où
-- vient chaque valeur, et l'empreinte du fichier pour reconnaître un doublon)
-- est dans un JSON chiffré propre au document (`document:<id>:coverage`).
-- En clair : la nature (contrat ou avenant), l'état de la lecture et le
-- rattachement d'un avenant à son contrat. Aucune donnée existante n'est touchée.
CREATE TABLE document_coverages (
  document_item_id uuid PRIMARY KEY REFERENCES documents (item_id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('contract', 'amendment')),
  -- done : lu sur place ; unreadable : rien de lisible (scan) ; manual : saisie à la main.
  read_status text NOT NULL CHECK (read_status IN ('done', 'unreadable', 'manual')),
  base_document_id uuid REFERENCES document_coverages (document_item_id) ON DELETE SET NULL,
  data_enc text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (base_document_id IS NULL OR (kind = 'amendment' AND base_document_id <> document_item_id))
);
CREATE INDEX document_coverages_base ON document_coverages (base_document_id) WHERE base_document_id IS NOT NULL;
