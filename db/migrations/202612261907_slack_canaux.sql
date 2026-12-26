-- V7 MSG3, étape 18A : les canaux Slack se lisent dans Messages.

-- Jusqu'où Alex a lu dans l'application d'origine, d'après elle. Comparé au passage suivant : seule une lecture nouvelle
-- fait avancer le repère de SYLAS, donc « Marquer non lu » tient. NULL : la source ne le dit pas.
ALTER TABLE message_threads ADD COLUMN source_read_key text CHECK (char_length(source_read_key) <= 120);

-- Le message d'une mention, dans son canal (thread_id) : « Voir dans le canal » y mène.
ALTER TABLE slack_waiting ADD COLUMN entry_id uuid REFERENCES message_entries (id) ON DELETE SET NULL;
CREATE INDEX slack_waiting_entry ON slack_waiting (entry_id) WHERE entry_id IS NOT NULL;
