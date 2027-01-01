-- Veille légale (ADR 0084) : les passages du contrôle de janvier.
--
-- Le contrôle lui-même se fait hors de SYLAS (un agent relit les sources
-- officielles). SYLAS garde seulement la trace qu'il a eu lieu, pour pouvoir
-- dire, fin janvier, qu'il manque — quel que soit l'agent branché. Une ligne
-- par passage : l'année contrôlée, le jour, et trois comptes. Aucun montant,
-- aucune source : ils sont dans le compte rendu de l'agent et dans les
-- propositions « À valider ».
CREATE TABLE legal_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  year integer NOT NULL CHECK (year BETWEEN 2020 AND 2100),
  reviewed_on date NOT NULL,
  -- Modifications proposées à Alex, repères pas encore publiés, repères non vérifiés.
  proposals integer NOT NULL DEFAULT 0 CHECK (proposals BETWEEN 0 AND 100),
  pending integer NOT NULL DEFAULT 0 CHECK (pending BETWEEN 0 AND 100),
  unverified integer NOT NULL DEFAULT 0 CHECK (unverified BETWEEN 0 AND 100),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX legal_reviews_year_idx ON legal_reviews (year, reviewed_on DESC);
