-- 202612191818_reglages_des_projets.sql
-- Pourquoi cette migration : la vue de pilotage des projets (plan unique 28). Un projet est une
-- casquette (Tigerstorm, Prêt…) ; on lui donne un statut à lui — actif, en attente, archivé — et une
-- étoile « favori », sans toucher à la casquette elle-même : archiver un projet ne l'enlève ni de
-- l'agenda, ni des mails, ni des tâches. Pas de ligne = actif, pas favori.
-- Aucune colonne n'est accordée au rôle des proches (sylas_member) : ils ne voient pas les projets.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

CREATE TABLE project_settings (
  context_id text PRIMARY KEY REFERENCES contexts (id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'waiting', 'archived')),
  favorite boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER project_settings_updated_at BEFORE UPDATE ON project_settings
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
