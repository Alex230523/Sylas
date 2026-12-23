-- 202612231336_transformations.sql
-- Pourquoi cette migration : Communication V7, étape 10B (12.2). « Transformer en… » crée un élément dans son module
-- depuis un mail ou un message ; cette table garde d'où il vient (lien retour) et évite de le créer deux fois. Un
-- message n'est pas un élément de SYLAS : un lien ordinaire (item_links) ne peut pas le désigner.
-- Aucun contenu n'est recopié ici. Une « opportunité » de sponsoring n'est ni promise ni accordée : nouvel état.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

CREATE TABLE transformations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mail_item_id uuid REFERENCES mail_messages (item_id) ON DELETE CASCADE,
  thread_id uuid REFERENCES message_threads (id) ON DELETE CASCADE,
  -- Effacer la copie d'une conversation retire le message : le lien vers la conversation reste.
  entry_id uuid REFERENCES message_entries (id) ON DELETE SET NULL,
  kind text NOT NULL CHECK (kind IN ('task', 'event', 'note', 'expense', 'application', 'contact', 'document', 'booking', 'sponsor')),
  target_item_id uuid REFERENCES items (id) ON DELETE CASCADE,
  funding_id uuid REFERENCES project_funding (id) ON DELETE CASCADE,
  -- Empreinte de la demande : la même confirmation envoyée deux fois ne crée qu'un élément.
  fingerprint text NOT NULL CHECK (fingerprint ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((mail_item_id IS NOT NULL) <> (thread_id IS NOT NULL)),
  CHECK (entry_id IS NULL OR thread_id IS NOT NULL),
  CHECK ((funding_id IS NOT NULL) = (kind = 'sponsor')),
  CHECK (kind = 'sponsor' OR target_item_id IS NOT NULL OR kind = 'document')
);
CREATE INDEX transformations_mail ON transformations (mail_item_id) WHERE mail_item_id IS NOT NULL;
CREATE INDEX transformations_entry ON transformations (entry_id) WHERE entry_id IS NOT NULL;
CREATE INDEX transformations_target ON transformations (target_item_id) WHERE target_item_id IS NOT NULL;

ALTER TABLE project_funding DROP CONSTRAINT project_funding_stage_check;
ALTER TABLE project_funding ADD CONSTRAINT project_funding_stage_check CHECK (stage IN ('opportunity', 'promised', 'granted'));
