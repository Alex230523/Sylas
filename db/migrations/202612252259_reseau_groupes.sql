-- 202612252259_reseau_groupes.sql
-- Pourquoi cette migration : Communication V7, étape 16E (C10). Alex crée ses propres groupes dans « Mon réseau ». Un
-- groupe EST une liste manuelle de l'annuaire (étape 04) montrée sur la carte : un seul nom, un seul jeu de membres,
-- jamais deux saisies. Une personne de plusieurs groupes peut aussi avoir un groupe principal choisi : celui de sa zone.
-- Rien de cela ne crée un projet, un lien entre les membres, une étiquette ou une proximité.
-- Seulement additive : l'ancien code ignore ces colonnes.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

ALTER TABLE crm_lists
  ADD COLUMN on_network boolean NOT NULL DEFAULT false,
  -- Une liste dynamique (« a une adresse mail ») n'est pas un cercle de personnes.
  ADD CONSTRAINT crm_lists_network_manual CHECK (NOT on_network OR kind = 'manual');

ALTER TABLE crm_network_people
  -- Groupe principal choisi par Alex ; NULL, ou un groupe quitté depuis : le plus personnel l'emporte.
  ADD COLUMN main_group text CHECK (main_group ~ '^[a-z0-9:-]{2,80}$');
