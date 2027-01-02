-- Un profil par type d'organisation (club adverse, fédération, sponsor…).
-- Le type choisit les champs proposés à l'écran ; les valeurs vivent toutes dans `profile`,
-- pour que changer de type n'efface rien.
ALTER TABLE crm_organizations
  ADD COLUMN kind text CHECK (kind IS NULL OR kind IN ('club-adverse', 'federation', 'sponsor', 'subsidiant', 'fournisseur', 'ecole', 'autre')),
  ADD COLUMN profile jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(profile) = 'object');
