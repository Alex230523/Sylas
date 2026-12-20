-- Plan unique 33 : le dépôt GitHub d'un projet (« propriétaire/nom »), choisi par Alex. Ses pull
-- requests ouvertes et ses échecs d'Actions rejoignent le tableau « à faire » du projet, avec leur
-- lien ; SYLAS ne fusionne jamais rien. Pas d'accès pour le rôle des proches, comme le reste de la table.
ALTER TABLE project_settings
  ADD COLUMN github_repo text CHECK (github_repo IS NULL OR github_repo ~ '^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$');
