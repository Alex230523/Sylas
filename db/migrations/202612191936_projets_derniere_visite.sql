-- Plan unique 29 : la dernière visite d'un projet (ouverture de sa fenêtre).
-- La carte résume ce qui a changé depuis : mails arrivés, tâches créées ou
-- faites, écart des chiffres. Vide tant que le projet n'a jamais été ouvert.
-- Pas d'accès pour le rôle des proches, comme le reste de la table.
ALTER TABLE project_settings ADD COLUMN seen_at timestamptz;
