-- Plan unique 34 : ce que Prêt verse à Alex (droits d'auteur, dividendes), à part des revenus de la société.

-- Le précompte retenu devient facultatif : « pas encore connu » plutôt qu'un taux deviné. Le net d'un
-- tel versement reste inconnu, et la fenêtre le dit.
ALTER TABLE income_payouts ALTER COLUMN withholding_rate DROP NOT NULL;

-- Un versement se corrige (montant, date, précompte) : on garde la date de la dernière correction.
ALTER TABLE income_payouts ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
-- Les versements existants n'ont jamais été corrigés : leur dernière modification est leur création.
UPDATE income_payouts SET updated_at = created_at;
CREATE TRIGGER income_payouts_updated_at BEFORE UPDATE ON income_payouts
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Rapprochement : la rentrée du compte PERSONNEL d'Alex qui correspond au versement. Une rentrée ne
-- sert qu'une fois, un versement n'a qu'une rentrée. Le compte de la société n'est jamais rapproché ici.
CREATE TABLE income_payout_receipts (
  transaction_item_id uuid PRIMARY KEY REFERENCES items (id) ON DELETE CASCADE,
  payout_id uuid NOT NULL UNIQUE REFERENCES income_payouts (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Un repère fiscal (plafond, taux) n'entre dans un calcul qu'une fois validé par Alex, pour une année
-- de revenus et pour la valeur exacte qu'il a vue. Si le repère change dans le code, la validation ne
-- vaut plus : la valeur est comparée à chaque lecture.
CREATE TABLE tax_parameter_validations (
  key text NOT NULL CHECK (key ~ '^[a-z0-9_.]{1,60}$'),
  income_year integer NOT NULL CHECK (income_year BETWEEN 2000 AND 2100),
  value numeric NOT NULL,
  validated_on date NOT NULL,
  note text CHECK (note IS NULL OR length(note) <= 200),
  PRIMARY KEY (key, income_year)
);
