-- Communication V7, étape 07A (M11) : la fenêtre de rédaction et le bouton cliquable.
-- Un brouillon peut maintenant être un NOUVEAU mail (sans mail d'origine), rédigé dans un document structuré et
-- versionné (paragraphes, boutons) d'où sortent, sur la même révision, le rendu HTML et le rendu texte de l'envoi.
-- Additive : les brouillons de réponse existants restent des réponses en texte (document NULL), rien n'est réécrit.

ALTER TABLE mail_drafts ALTER COLUMN mail_item_id DROP NOT NULL;
ALTER TABLE mail_drafts
  ADD COLUMN kind text NOT NULL DEFAULT 'reply' CHECK (kind IN ('reply', 'new')),
  -- Le compte d'envoi d'un nouveau mail (une réponse part du compte qui a reçu le mail d'origine).
  ADD COLUMN connector_id text REFERENCES connectors (id) ON DELETE CASCADE,
  ADD COLUMN bcc_addresses jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(bcc_addresses) = 'array'),
  -- Document de rédaction versionné ({ "v": 1, "blocks": [...] }) ; NULL pour une réponse en texte d'avant.
  ADD COLUMN document jsonb CHECK (document IS NULL OR (jsonb_typeof(document) = 'object' AND document ? 'v')),
  -- Révision du brouillon : une sauvegarde partie d'une révision dépassée est refusée (deux fenêtres).
  ADD COLUMN revision integer NOT NULL DEFAULT 0 CHECK (revision >= 0),
  ADD COLUMN context_id text REFERENCES contexts (id) ON DELETE SET NULL,
  ADD CONSTRAINT mail_drafts_kind_origin CHECK ((kind = 'new') = (mail_item_id IS NULL)),
  ADD CONSTRAINT mail_drafts_new_account CHECK (kind = 'reply' OR connector_id IS NOT NULL);

CREATE INDEX mail_drafts_compositions ON mail_drafts (updated_at DESC) WHERE kind = 'new' AND status IN ('draft', 'queued', 'failed');
