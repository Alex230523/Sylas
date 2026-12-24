-- 202612241842_mails_style_signatures.sql
-- Pourquoi cette migration : Communication V7, 11.3 et M10 (étape 13A). Une signature garde ses styles (gras, couleur,
-- lien) à côté de son texte ; « Mon style personnel » garde des préférences d'écriture, jamais un extrait de mail.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

-- Les passages stylés ; NULL : un simple texte (toutes les signatures d'avant). Le texte reste dans `body`.
ALTER TABLE mail_signatures ADD COLUMN runs jsonb CHECK (runs IS NULL OR jsonb_typeof(runs) = 'array');
ALTER TABLE mail_drafts ADD COLUMN signature_runs jsonb CHECK (signature_runs IS NULL OR jsonb_typeof(signature_runs) = 'array');
ALTER TABLE mail_draft_versions ADD COLUMN signature_runs jsonb CHECK (signature_runs IS NULL OR jsonb_typeof(signature_runs) = 'array');

-- Un profil par projet et type de relation, créé seulement quand Alex le demande.
CREATE TABLE writing_styles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- NULL : hors projet.
  context_id text REFERENCES contexts (id) ON DELETE CASCADE,
  relation text NOT NULL CHECK (relation IN ('proches', 'pro', 'autres')),
  -- Des valeurs d'une liste fermée (salutation, registre, longueur…), jamais une phrase d'un mail.
  learned jsonb NOT NULL CHECK (jsonb_typeof(learned) = 'object'),
  -- Ce qu'Alex a corrigé : l'emporte sur ce qui a été relevé.
  chosen jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(chosen) = 'object'),
  samples integer NOT NULL CHECK (samples >= 0),
  suspended_at timestamptz,
  learned_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX writing_styles_one ON writing_styles (coalesce(context_id, ''), relation);
