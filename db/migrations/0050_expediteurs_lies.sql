-- 0050_expediteurs_lies.sql
-- Pourquoi cette migration : demande d'Alex du 17/12/2026, « lier une adresse
-- mail avec un projet ». Une adresse (« camille@club.example ») ou tout un
-- domaine (« @club.example ») est reliée à une casquette : ses mails, reçus ou
-- déjà là, portent cette casquette, avant toute proposition de l'IA.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué.

CREATE TABLE mail_sender_contexts (
  -- Une adresse entière, ou « @domaine » pour tout un domaine ; toujours en minuscules.
  sender text PRIMARY KEY CHECK (
    sender = lower(sender) AND length(sender) <= 320
    AND (sender ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' OR sender ~ '^@[^@\s]+\.[^@\s]+$')
  ),
  context_id text NOT NULL REFERENCES contexts (id) ON UPDATE CASCADE ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
