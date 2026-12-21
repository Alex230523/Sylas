-- Plan unique, étape 44 : conseils d'entraînement facultatifs. Une semaine
-- proposée par des règles locales (jamais par une IA : le sport ne part chez
-- aucun fournisseur, ADR 0028). Option coupée par défaut : rien n'est
-- proposé tant qu'Alex ne l'a pas activée dans Réglages › Sport.
ALTER TABLE sport_settings ADD COLUMN coach_enabled boolean NOT NULL DEFAULT false;
