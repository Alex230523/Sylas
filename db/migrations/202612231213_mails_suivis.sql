-- 202612231213_mails_suivis.sql
-- Pourquoi cette migration : Communication V7, étape 10A (12.1). Un suivi « en attente de réponse » n'était qu'une
-- tâche : une réponse d'absence le fermait, plusieurs destinataires n'en faisaient qu'un, le délai était fixe. La
-- tâche reste la seule porteuse de l'échéance (aucune tâche en double) ; ces tables disent qui a répondu, par où.
-- Rien ici ne copie un message : une proposition refusée ne garde que l'identifiant du message.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

CREATE TABLE mail_followups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  connector_id text NOT NULL REFERENCES connectors (id) ON DELETE CASCADE,
  -- Même clé que les conversations : le fil du fournisseur, sinon l'identifiant du mail.
  thread_key text NOT NULL,
  -- Le mail qui ouvre le fil depuis le suivi (celui auquel Alex a répondu, ou son propre envoi).
  mail_item_id uuid NOT NULL REFERENCES mail_messages (item_id) ON DELETE CASCADE,
  task_item_id uuid NOT NULL UNIQUE REFERENCES tasks (item_id) ON DELETE CASCADE,
  sent_at timestamptz NOT NULL,
  delay_days smallint NOT NULL CHECK (delay_days BETWEEN 1 AND 90),
  -- Le délai a été réglé pour ce fil : celui du projet ne le remplace plus.
  custom_delay boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'partial', 'closed')),
  outcome text CHECK (outcome IN ('reply', 'elsewhere', 'manual')),
  -- Ce qui manque encore après une réponse partielle, écrit par Alex.
  remaining text CHECK (remaining IS NULL OR length(btrim(remaining)) BETWEEN 1 AND 500),
  nudges smallint NOT NULL DEFAULT 0,
  closed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'closed') = (closed_at IS NOT NULL)),
  CHECK (outcome IS NULL OR status = 'closed')
);
-- Un seul suivi ouvert par fil.
CREATE UNIQUE INDEX mail_followups_one_open ON mail_followups (connector_id, thread_key) WHERE status <> 'closed';
CREATE TRIGGER mail_followups_updated_at BEFORE UPDATE ON mail_followups FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE mail_followup_recipients (
  followup_id uuid NOT NULL REFERENCES mail_followups (id) ON DELETE CASCADE,
  address text NOT NULL CHECK (address = lower(address) AND length(address) BETWEEN 3 AND 320),
  name text CHECK (name IS NULL OR length(name) <= 200),
  -- 'auto' : réponse automatique (absence, accusé) ; 'failed' : le mail n'est pas arrivé. Ni l'un ni l'autre n'est une réponse.
  state text NOT NULL DEFAULT 'waiting' CHECK (state IN ('waiting', 'auto', 'failed', 'replied')),
  state_at timestamptz,
  PRIMARY KEY (followup_id, address)
);

-- Délai de relance d'un projet ; sans ligne, le délai habituel (5 jours).
CREATE TABLE mail_followup_delays (
  context_id text PRIMARY KEY REFERENCES contexts (id) ON DELETE CASCADE,
  days smallint NOT NULL CHECK (days BETWEEN 1 AND 90),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Ce qu'Alex a décidé d'une « réponse possible » vue sur une messagerie : elle n'est plus reproposée.
CREATE TABLE mail_followup_decisions (
  followup_id uuid NOT NULL REFERENCES mail_followups (id) ON DELETE CASCADE,
  entry_id uuid NOT NULL REFERENCES message_entries (id) ON DELETE CASCADE,
  decision text NOT NULL CHECK (decision IN ('closed', 'partial', 'unrelated', 'later')),
  until timestamptz,
  decided_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (followup_id, entry_id),
  CHECK ((decision = 'later') = (until IS NOT NULL))
);

-- Les suivis déjà en cours (une tâche « Réponse attendue » liée à son mail) sont repris, avec leur expéditeur.
INSERT INTO mail_followups (connector_id, thread_key, mail_item_id, task_item_id, sent_at, delay_days)
SELECT DISTINCT ON (m.connector_id, coalesce(m.thread_id, m.provider_id))
       m.connector_id, coalesce(m.thread_id, m.provider_id), m.item_id, t.item_id, i.created_at, 5
  FROM tasks t
  JOIN items i ON i.id = t.item_id AND i.archived_at IS NULL
  JOIN item_links l ON l.from_item_id = t.item_id AND l.relation = 'created_from'
  JOIN mail_messages m ON m.item_id = l.to_item_id
 WHERE t.status = 'waiting' AND i.title LIKE 'Réponse attendue : %'
 ORDER BY m.connector_id, coalesce(m.thread_id, m.provider_id), i.created_at DESC
ON CONFLICT (task_item_id) DO NOTHING;
INSERT INTO mail_followup_recipients (followup_id, address, name)
SELECT f.id, lower(m.from_address), left(m.from_name, 200)
  FROM mail_followups f JOIN mail_messages m ON m.item_id = f.mail_item_id
 WHERE length(m.from_address) BETWEEN 3 AND 320;
