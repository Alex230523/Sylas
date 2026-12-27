-- 202612271127_finances_biens_problemes.sql
-- Pourquoi cette migration : suite des biens immobiliers (ADR 0068), réponses
-- d'Alex du 27/12/2026 : pour un problème sur un bien (fuite, panne, sinistre,
-- travaux), garder une tâche liée, le coût et qui paie, l'artisan et les
-- échanges, les photos et documents (ADR 0070). Un problème est un élément
-- (`items.kind = 'property_issue'`) : photos, devis, mails et messages s'y
-- relient par les liens universels, rien n'est recopié.
-- Aucun accord au rôle des proches : la table reste à Alex.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

CREATE TABLE property_issues (
  item_id uuid PRIMARY KEY REFERENCES items (id) ON DELETE CASCADE,
  property_id uuid NOT NULL REFERENCES properties (item_id) ON DELETE CASCADE,
  kind text NOT NULL DEFAULT 'panne'
    CHECK (kind IN ('panne', 'degat', 'sinistre', 'travaux', 'entretien', 'administratif', 'autre')),
  status text NOT NULL DEFAULT 'ouvert' CHECK (status IN ('ouvert', 'en_cours', 'regle')),
  opened_on date NOT NULL,
  resolved_on date,
  -- Devis reçu et montant final, en centimes.
  quote_cents bigint CHECK (quote_cents IS NULL OR quote_cents >= 0),
  cost_cents bigint CHECK (cost_cents IS NULL OR cost_cents >= 0),
  payer text CHECK (payer IS NULL OR payer IN ('moi', 'locataire', 'bailleur', 'assurance', 'copropriete', 'partage')),
  -- L'artisan, le syndic, l'assureur : une fiche des Contacts.
  contact_item_id uuid REFERENCES items (id) ON DELETE SET NULL,
  -- La tâche créée avec le problème, fermée quand il est réglé.
  task_item_id uuid REFERENCES items (id) ON DELETE SET NULL,
  CHECK (resolved_on IS NULL OR resolved_on >= opened_on),
  CHECK ((status = 'regle') = (resolved_on IS NOT NULL))
);
CREATE INDEX property_issues_property ON property_issues (property_id, status, opened_on DESC);
CREATE INDEX property_issues_contact ON property_issues (contact_item_id) WHERE contact_item_id IS NOT NULL;
