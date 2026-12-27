-- 202612271237_finances_biens_mouvements.sql
-- Pourquoi cette migration : suite des biens immobiliers (ADR 0068), réponse
-- d'Alex du 27/12/2026 : les montants d'un bien viennent d'Actual **et** d'une
-- saisie à la main (ADR 0071). Les transactions d'Actual se rattachent à un bien
-- par un lien universel (rien à stocker ici) ou par une règle : « toute
-- transaction dont le libellé contient ce texte ». Ce qui n'est pas dans Actual
-- (un loyer payé en liquide, un compte non suivi) se saisit comme mouvement.
-- Aucun accord au rôle des proches : ces tables restent à Alex.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

CREATE TABLE property_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties (item_id) ON DELETE CASCADE,
  booked_on date NOT NULL,
  -- Positif : reçu ; négatif : payé.
  amount_cents bigint NOT NULL CHECK (amount_cents <> 0),
  label text NOT NULL CHECK (length(trim(label)) BETWEEN 1 AND 200),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX property_movements_property ON property_movements (property_id, booked_on DESC);

CREATE TABLE property_tx_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES properties (item_id) ON DELETE CASCADE,
  -- Texte cherché dans le libellé de la transaction, déjà en minuscules et sans accents.
  pattern text NOT NULL CHECK (length(pattern) BETWEEN 3 AND 120),
  direction text NOT NULL DEFAULT 'any' CHECK (direction IN ('any', 'in', 'out')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (property_id, pattern, direction)
);
