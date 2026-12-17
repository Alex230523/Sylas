-- 0048_hors_ligne.sql
-- Pourquoi cette migration : lot 19, ADR 0049. Ce qu'Alex fait hors ligne
-- (tâches, agenda, notes) attend dans son navigateur, puis repart au retour
-- du réseau. Chaque opération porte un identifiant choisi par le navigateur :
-- la rejouer ne fait rien deux fois. Sa version de départ (date de
-- modification de l'élément) révèle un conflit, montré et jamais écrasé.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué.

CREATE TABLE offline_operations (
  id uuid PRIMARY KEY,
  action text NOT NULL CHECK (action ~ '^[a-z_]+(\.[a-z_]+)+$'),
  outcome text NOT NULL CHECK (outcome IN ('applied', 'conflict', 'rejected')),
  -- L'élément créé ou touché (jamais son contenu).
  item_id uuid,
  -- Pour un conflit : la version du serveur, que le navigateur montre à Alex.
  server_version text CHECK (server_version IS NULL OR length(server_version) <= 64),
  message text CHECK (message IS NULL OR length(message) <= 300),
  received_at timestamptz NOT NULL DEFAULT now()
);
-- Gardées 90 jours : bien plus que ce qu'un navigateur garde une opération en attente.
CREATE INDEX offline_operations_received ON offline_operations (received_at);
