-- 202612271004_finances_biens_prets.sql
-- Pourquoi cette migration : suite des biens immobiliers (ADR 0068), demandée par
-- Alex le 27/12/2026 : un simulateur d'achat et le prêt d'un bien. Un prêt garde
-- le capital, le taux annuel et la durée ; la mensualité, les intérêts et le
-- capital restant dû se calculent à la lecture (ADR 0069), rien n'est stocké en
-- double. Sans date de première mensualité, le prêt est une simulation ou n'a
-- pas commencé : tout le capital reste dû.
-- Aucun accord au rôle des proches : la table reste à Alex.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

CREATE TABLE property_loans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties (item_id) ON DELETE CASCADE,
  label text NOT NULL DEFAULT 'Prêt' CHECK (length(trim(label)) BETWEEN 1 AND 120),
  principal_cents bigint NOT NULL CHECK (principal_cents > 0),
  -- Taux annuel en pour cent (3,25 pour 3,25 %).
  rate_pct numeric(6, 3) NOT NULL CHECK (rate_pct >= 0 AND rate_pct <= 30),
  months smallint NOT NULL CHECK (months BETWEEN 1 AND 600),
  first_payment_on date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX property_loans_property ON property_loans (property_id);
CREATE TRIGGER property_loans_updated_at BEFORE UPDATE ON property_loans
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
