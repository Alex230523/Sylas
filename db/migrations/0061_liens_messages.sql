-- Les liens d'un échange restent dans SYLAS. Une suppression de fiche ne doit pas supprimer le message.
ALTER TABLE slack_waiting
  ADD COLUMN person_id uuid REFERENCES crm_people(item_id) ON DELETE SET NULL,
  ADD COLUMN context_id text REFERENCES contexts(id) ON DELETE SET NULL,
  ADD COLUMN reply_due date,
  ADD COLUMN show_identity boolean NOT NULL DEFAULT false,
  ADD COLUMN link_revision integer NOT NULL DEFAULT 0;
CREATE INDEX slack_waiting_person ON slack_waiting(person_id) WHERE person_id IS NOT NULL;
