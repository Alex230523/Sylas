-- « Traité » sur une conversation d'« À traiter » (29/12/2026) : Alex dit qu'elle n'attend plus de réponse
-- (une conversation qui se finit, sans rien à répondre). Elle revient au prochain message reçu :
-- on garde l'heure du geste et on la compare à last_incoming_at, sans rien marquer lu.
ALTER TABLE message_threads ADD COLUMN handled_at timestamptz;
