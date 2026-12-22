-- Communication V7, étape 07B (seconde partie, M11) : les réponses et les transferts s'écrivent dans la même fenêtre
-- de rédaction que les nouveaux mails.
-- - Une réponse reste un brouillon `reply` rattaché à son mail (un seul brouillon ouvert par mail, comme avant) ;
--   « Répondre à tous » est mémorisé pour l'écran et le contrôle avant envoi.
-- - Un transfert est un nouveau mail (`kind = 'new'`, hors du fil) qui garde le mail transféré : sa citation suit le
--   texte d'Alex, protégée, et l'écran dit ce qui n'est pas repris (pièces jointes).
-- Additive : aucune ligne existante n'est réécrite.

ALTER TABLE mail_drafts
  ADD COLUMN reply_all boolean NOT NULL DEFAULT false,
  ADD COLUMN forward_of uuid REFERENCES items (id) ON DELETE SET NULL,
  ADD CONSTRAINT mail_drafts_forward_new CHECK (forward_of IS NULL OR kind = 'new'),
  ADD CONSTRAINT mail_drafts_reply_all CHECK (NOT reply_all OR kind = 'reply');
