-- 202612211459_mails_lecture_synchronisee.sql
-- Pourquoi cette migration : Communication V7, étape 05A (M6, M7). Ouvrir un mail le marque lu dans SYLAS
-- et chez le fournisseur ; « Non lu » et l'étoile (« Important ») suivent le même chemin. La boîte d'envoi
-- apprend donc trois opérations de plus, toutes réversibles et sans contenu.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

ALTER TABLE mail_outbox DROP CONSTRAINT mail_outbox_operation_check;
ALTER TABLE mail_outbox
  ADD CONSTRAINT mail_outbox_operation_check CHECK (operation IN ('send', 'archive', 'mark_read', 'mark_unread', 'star', 'unstar'));

-- La liste groupe par conversation (compte + fil) et lit le dernier échange : un index qui suit cet ordre.
CREATE INDEX mail_messages_thread_recent ON mail_messages (connector_id, thread_id, received_at DESC);
