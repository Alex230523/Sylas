-- 202612211701_mails_gestion_annulation.sql
-- Pourquoi cette migration : Communication V7, étape 05B (M6, M7). Corbeille et restauration chez le fournisseur ;
-- chaque geste réversible reste 20 secondes annulable avant de partir (un groupe d'opérations, son échéance, le
-- dossier d'avant) ; la mise en attente personnelle d'une conversation, propre à SYLAS.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

ALTER TABLE mail_outbox DROP CONSTRAINT mail_outbox_operation_check;
ALTER TABLE mail_outbox
  ADD CONSTRAINT mail_outbox_operation_check
  CHECK (operation IN ('send', 'archive', 'mark_read', 'mark_unread', 'star', 'unstar', 'trash', 'untrash'));

-- Un geste d'Alex (une ligne, une sélection) = un groupe : « Annuler » le défait entier tant que l'échéance
-- (next_attempt_at) n'est pas passée. Le dossier d'avant sert à remettre le mail en place dans SYLAS.
ALTER TABLE mail_outbox
  ADD COLUMN undo_group uuid,
  ADD COLUMN previous_folder text CHECK (previous_folder IS NULL OR previous_folder IN ('inbox', 'sent', 'archive', 'drafts', 'spam', 'trash', 'other'));
CREATE INDEX mail_outbox_undo ON mail_outbox (undo_group) WHERE undo_group IS NOT NULL;

-- Mise en attente d'une conversation (compte + fil) : hors de la boîte de réception jusqu'à l'instant choisi,
-- puis de retour une fois. Rien ne change chez le fournisseur.
CREATE TABLE mail_snoozes (
  connector_id text NOT NULL REFERENCES connectors (id) ON DELETE CASCADE,
  thread_key text NOT NULL CHECK (length(thread_key) BETWEEN 1 AND 500),
  until timestamptz NOT NULL,
  undo_group uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (connector_id, thread_key)
);
CREATE INDEX mail_snoozes_until ON mail_snoozes (until);
