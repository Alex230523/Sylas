-- 202612251451_slack_conversations.sql
-- Pourquoi cette migration : Communication V7, étape 16A (MSG5, MSG7). Les conversations privées de Slack s'ouvrent dans
-- Messages, avec leurs fils de réponses. Un échange en attente (`slack_waiting`) et sa conversation ne font plus qu'une ligne.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

-- La conversation gardée d'un message privé en attente ; posée par la relève (l'identifiant natif n'est connu qu'en empreinte).
ALTER TABLE slack_waiting ADD COLUMN thread_id uuid REFERENCES message_threads (id) ON DELETE SET NULL;
CREATE INDEX slack_waiting_thread ON slack_waiting (thread_id) WHERE thread_id IS NOT NULL;

-- Fil de réponses : l'empreinte du message auquel on répond (celle de sa colonne native_key). NULL hors d'un fil.
ALTER TABLE message_entries ADD COLUMN thread_root_key text CHECK (thread_root_key ~ '^[a-z0-9-]{1,32}\.[0-9a-f]{64}$');
CREATE INDEX message_entries_root ON message_entries (thread_id, thread_root_key) WHERE thread_root_key IS NOT NULL;

-- Ces conversations n'avaient aucun écran : ce qui précède la dernière réponse d'Alex, ou date de plus de quatorze jours,
-- n'est pas « non lu ». Le repère de lecture ne recule jamais.
UPDATE message_threads t
   SET read_sort_key = seen.k, read_at = now()
  FROM (SELECT e.thread_id, max(e.sort_key) AS k
          FROM message_entries e JOIN message_threads s ON s.id = e.thread_id
          JOIN message_accounts a ON a.id = s.account_id AND a.source = 'slack'
         WHERE e.direction = 'out' OR e.sent_at < now() - interval '14 days'
         GROUP BY e.thread_id) seen
 WHERE t.id = seen.thread_id AND (t.read_sort_key IS NULL OR t.read_sort_key < seen.k);
