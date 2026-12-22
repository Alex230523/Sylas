-- Communication V7, étape 07C (M11, 11.3 et 11.4) : signatures selon le destinataire et le fil, historique des
-- versions d'un brouillon. Additive.

-- Les signatures d'Alex, par compte : une complète et une courte communes au compte, et au besoin une complète et une
-- courte propres à un projet existant. Le texte est celui qu'Alex a écrit : SYLAS n'invente ni fonction ni coordonnées.
CREATE TABLE mail_signatures (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  connector_id text NOT NULL REFERENCES connectors (id) ON DELETE CASCADE,
  context_id text REFERENCES contexts (id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('full', 'short')),
  body text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 2000),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX mail_signatures_one ON mail_signatures (connector_id, coalesce(context_id, ''), kind);

-- La signature d'un brouillon : choisie par SYLAS (« auto ») tant qu'Alex n'en a pas choisi une, et retouchée ou
-- non pour ce mail seulement. Les brouillons d'avant n'en ont pas (« none ») : rien n'est ajouté à un mail en cours.
ALTER TABLE mail_drafts
  ADD COLUMN signature_choice text NOT NULL DEFAULT 'none' CHECK (signature_choice IN ('auto', 'full', 'short', 'none')),
  ADD COLUMN signature_id uuid REFERENCES mail_signatures (id) ON DELETE SET NULL,
  ADD COLUMN signature_body text CHECK (signature_body IS NULL OR length(signature_body) <= 2000),
  ADD COLUMN signature_edited boolean NOT NULL DEFAULT false,
  ADD COLUMN signature_reason text CHECK (signature_reason IS NULL OR length(signature_reason) <= 300);

-- Les versions d'un brouillon : le texte (document, objet, signature), jamais les destinataires, le compte ni les
-- pièces jointes — une restauration ne les rétablit donc jamais. Les étapes manuelles sont regroupées (pas une
-- version par touche) ; l'origine dit manuel, IA, restauration ou variante d'une autre fenêtre. Effacées avec le
-- brouillon (envoi, suppression).
CREATE TABLE mail_draft_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  draft_id uuid NOT NULL REFERENCES mail_drafts (id) ON DELETE CASCADE,
  origin text NOT NULL CHECK (origin IN ('manual', 'ai', 'restore', 'conflict', 'original')),
  nature text NOT NULL CHECK (length(nature) BETWEEN 1 AND 300),
  subject text NOT NULL DEFAULT '',
  document jsonb NOT NULL CHECK (jsonb_typeof(document) = 'object' AND document ? 'v'),
  signature_body text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX mail_draft_versions_draft ON mail_draft_versions (draft_id, created_at DESC);
