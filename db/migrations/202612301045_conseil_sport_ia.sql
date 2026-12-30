-- Conseiller sport par IA (30/12/2026, ADR 0079, décision d'Alex) : une catégorie de données « sante »
-- (séances, séries, objectifs, forme du jour, sommeil) qu'un fournisseur ne reçoit QUE si Alex la coche
-- lui-même dans Réglages › IA. Personne ne la reçoit par défaut : la règle de l'ADR 0024 reste le réglage d'origine.
ALTER TABLE ai_providers DROP CONSTRAINT ai_providers_categories_check;
ALTER TABLE ai_providers ADD CONSTRAINT ai_providers_categories_check
  CHECK (categories <@ ARRAY['publique', 'personnelle', 'tiers', 'finances', 'sante']);

-- Le dernier conseil écrit par l'IA : une seule ligne, remplacée à chaque nouveau conseil. Le texte parle de
-- la forme et du sommeil d'Alex : il est chiffré (contexte « sport:conseil-ia »).
CREATE TABLE sport_ai_advice (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  generated_at timestamptz NOT NULL DEFAULT now(),
  -- Jour (Bruxelles) des faits envoyés.
  facts_day date NOT NULL,
  advice_enc text NOT NULL,
  provider text NOT NULL,
  prompt_version text NOT NULL CHECK (length(prompt_version) BETWEEN 1 AND 40)
);
