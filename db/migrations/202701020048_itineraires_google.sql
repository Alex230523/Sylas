-- Itinéraires Google (lot 2 de « Trajets et lieux », ADR 0086) : Alex branche lui-même une clé de l'API Routes de
-- Google. SYLAS y envoie deux adresses de ses lieux fréquents et garde la durée estimée, sous un quota mensuel.

-- Le branchement : une seule ligne. La clé est chiffrée (encryptField, contexte « route_settings.api_key »).
CREATE TABLE route_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  api_key_encrypted text NOT NULL,
  monthly_quota integer NOT NULL CHECK (monthly_quota BETWEEN 1 AND 9000),
  connected_at timestamptz NOT NULL DEFAULT now()
);

-- Les appels du mois (jour = le premier du mois, heure de Bruxelles) : c'est le compteur du quota.
CREATE TABLE route_calls (
  month date PRIMARY KEY,
  calls integer NOT NULL DEFAULT 0 CHECK (calls >= 0)
);

-- La dernière estimation d'un trajet entre deux lieux, par moyen de transport.
CREATE TABLE route_estimates (
  from_place_id uuid NOT NULL REFERENCES frequent_places (id) ON DELETE CASCADE,
  to_place_id uuid NOT NULL REFERENCES frequent_places (id) ON DELETE CASCADE,
  mode text NOT NULL CHECK (mode IN ('transit', 'bike', 'walk', 'car')),
  seconds integer NOT NULL CHECK (seconds > 0),
  meters integer CHECK (meters IS NULL OR meters >= 0),
  fetched_at timestamptz NOT NULL,
  PRIMARY KEY (from_place_id, to_place_id, mode),
  CHECK (from_place_id <> to_place_id)
);

CREATE INDEX route_estimates_to_idx ON route_estimates (to_place_id);
