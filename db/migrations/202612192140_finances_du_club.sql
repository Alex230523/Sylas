-- Plan unique 32 : les finances du club (Tigerstorm).

-- Un sponsor ou un subside est d'abord promis, puis accordé ; le montant peut ne pas être connu au
-- moment de la promesse. Deux dates à suivre en plus de la « prochaine démarche » : le rapport à
-- rendre et le renouvellement.
ALTER TABLE project_funding
  ADD COLUMN stage text NOT NULL DEFAULT 'granted' CHECK (stage IN ('promised', 'granted')),
  ADD COLUMN report_on date,
  ADD COLUMN renewal_on date,
  ALTER COLUMN amount_eur DROP NOT NULL;

-- Les tranches attendues d'un financement (un subside en deux tranches, un sponsor qui verse en mars
-- et en septembre) : date et montant.
CREATE TABLE project_funding_installments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  funding_id uuid NOT NULL REFERENCES project_funding (id) ON DELETE CASCADE,
  due_on date NOT NULL,
  amount_eur numeric(10, 2) NOT NULL CHECK (amount_eur > 0 AND amount_eur <= 10000000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX project_funding_installments_funding ON project_funding_installments (funding_id, due_on);

-- Le rapprochement : une rentrée du compte du club reconnue comme le versement d'un financement.
-- La clé est la transaction : une même rentrée ne peut être comptée deux fois, ni pour deux financements.
CREATE TABLE project_funding_receipts (
  transaction_item_id uuid PRIMARY KEY REFERENCES items (id) ON DELETE CASCADE,
  funding_id uuid NOT NULL REFERENCES project_funding (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX project_funding_receipts_funding ON project_funding_receipts (funding_id);
