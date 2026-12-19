-- 202612191544_releve_des_messages.sql
-- Pourquoi cette migration : l'indicateur de la relève du Mac dans SYLAS (remplace le bouton de
-- l'extension Chrome). L'agent envoie après chaque passage un bilan fermé : réseau, état choisi
-- dans une liste, heure, nombre d'ajouts. Ni texte, ni nom, ni identifiant de compte, ni jeton.
-- Une ligne par jeton Messages : le bilan disparaît avec le jeton révoqué puis supprimé.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

CREATE TABLE message_relay_reports (
  token_id uuid PRIMARY KEY REFERENCES capture_tokens(id) ON DELETE CASCADE,
  reported_at timestamptz NOT NULL DEFAULT now(),
  agent_version text NOT NULL CHECK (agent_version ~ '^[0-9]{1,3}[.][0-9]{1,3}$'),
  accounts jsonb NOT NULL CHECK (jsonb_typeof(accounts) = 'array' AND jsonb_array_length(accounts) <= 10)
);
