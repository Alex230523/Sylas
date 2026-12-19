-- Les extraits choisis par le propriétaire sont indépendants du relevé Slack.
CREATE TABLE shared_messages (
 id uuid PRIMARY KEY,
 platform text NOT NULL CHECK(platform IN ('WhatsApp','Messenger','Instagram','LinkedIn')),
 content_encrypted text NOT NULL,
 received_at timestamptz NOT NULL,
 fingerprint text NOT NULL UNIQUE,
 person_id uuid REFERENCES crm_people(item_id) ON DELETE SET NULL,
 context_id text REFERENCES contexts(id) ON DELETE SET NULL,
 reply_due date,
 link_revision integer NOT NULL DEFAULT 0
);
CREATE INDEX shared_messages_date ON shared_messages(received_at DESC);
