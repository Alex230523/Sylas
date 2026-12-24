-- 202612241652_messages_engagements.sql
-- Pourquoi cette migration : Communication V7, MSG9 (étape 12C). SYLAS repère promesses, changements de programme et
-- décisions en relisant les mails et messages déjà là : ce qui est repéré ne s'enregistre pas. Seules les réponses
-- d'Alex se gardent ici : promesse confirmée, faite ou ignorée, changement appliqué ou ignoré, décision corrigée.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

CREATE TABLE commitments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner text NOT NULL CHECK (owner IN ('moi', 'autre')),
  status text NOT NULL CHECK (status IN ('open', 'done', 'ignored')),
  -- { text, who } chiffré, contexte `commitments/<id>` ; vide pour une promesse ignorée : rien à garder d'elle.
  content_encrypted text,
  person_id uuid REFERENCES crm_people (item_id) ON DELETE SET NULL,
  context_id text REFERENCES contexts (id) ON DELETE SET NULL,
  due_on date,
  task_item_id uuid REFERENCES items (id) ON DELETE SET NULL,
  -- Le mail ou le message qui montre que c'est fait, choisi par Alex.
  proof_mail_id uuid REFERENCES mail_messages (item_id) ON DELETE SET NULL,
  proof_entry_id uuid REFERENCES message_entries (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'ignored') = (content_encrypted IS NULL))
);
CREATE INDEX commitments_status ON commitments (status, updated_at DESC);
CREATE TRIGGER commitments_updated_at BEFORE UPDATE ON commitments FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Les phrases d'où vient une promesse : la même, dite par mail et par message, n'en fait qu'une.
CREATE TABLE commitment_sources (
  commitment_id uuid NOT NULL REFERENCES commitments (id) ON DELETE CASCADE,
  mail_item_id uuid REFERENCES mail_messages (item_id) ON DELETE CASCADE,
  entry_id uuid REFERENCES message_entries (id) ON DELETE CASCADE,
  -- Empreinte de la phrase, jamais la phrase.
  sentence text NOT NULL CHECK (sentence ~ '^[0-9a-f]{64}$'),
  CHECK (num_nonnulls(mail_item_id, entry_id) = 1)
);
CREATE UNIQUE INDEX commitment_sources_mail ON commitment_sources (mail_item_id, sentence) WHERE mail_item_id IS NOT NULL;
CREATE UNIQUE INDEX commitment_sources_entry ON commitment_sources (entry_id, sentence) WHERE entry_id IS NOT NULL;
CREATE INDEX commitment_sources_commitment ON commitment_sources (commitment_id);

-- Un changement appliqué ou ignoré pour un événement : jusqu'à ce message-là, il ne revient plus.
CREATE TABLE message_change_answers (
  thread_id uuid NOT NULL REFERENCES message_threads (id) ON DELETE CASCADE,
  event_item_id uuid NOT NULL REFERENCES items (id) ON DELETE CASCADE,
  up_to_sort_key text NOT NULL CHECK (length(up_to_sort_key) BETWEEN 1 AND 120),
  answer text NOT NULL CHECK (answer IN ('applied', 'ignored')),
  answered_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (thread_id, event_item_id)
);

-- L'état corrigé par Alex ; 'aucune' : ce message n'est pas une décision.
CREATE TABLE message_decision_marks (
  entry_id uuid PRIMARY KEY REFERENCES message_entries (id) ON DELETE CASCADE,
  state text NOT NULL CHECK (state IN ('proposition', 'confirmee', 'remplacee', 'annulee', 'aucune')),
  marked_at timestamptz NOT NULL DEFAULT now()
);
